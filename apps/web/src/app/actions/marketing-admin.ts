'use server';

/**
 * Commerce OS marketing actions: campaigns, subscribers, loyalty adjustments.
 * Same pattern as actions/admin.ts: requireStaff(permission) → brand scope → zod → change → audit() (no PII).
 */
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { prisma, type Prisma } from '@bt/db';
import { BULK_SMS_LIMITS, buildList, csvRows, describeAudience, detectColumns, exactProblem, describeWindow, inSendWindow, LOYALTY_TIERS, nextWindowStart, normaliseEmail, normalizeTzPhone, parseCsv, parsePasted, usesCode, type Audience, type InvalidRow } from '@bt/core';
import type { ActionResult } from '@/lib/types';
import { AuthError, requireStaff, type StaffContext } from '@/server/auth';
import { audit } from '@/server/audit';
import { adjustPoints } from '@/server/loyalty';
import { BRAND_NAMES, CampaignError, resolveAudience, sendCampaign, testSend, unsubscribeSubscriber, usableCode } from '@/server/marketing';
import { limit, RateLimitError } from '@/server/ratelimit';
import { createList, sendWindow, suppressedPhones } from '@/server/sms-lists';

type Msg = { message?: string };

function fail(e: unknown): { ok: false; error: string; field?: string } {
  unstable_rethrow(e);
  if (e instanceof AuthError || e instanceof RateLimitError || e instanceof CampaignError) return { ok: false, error: e.message };
  if (e instanceof z.ZodError) {
    const i = e.issues[0];
    const field = String(i?.path[0] ?? '');
    return { ok: false, error: i ? `${field ? `${field}: ` : ''}${i.message}` : 'Check the form and try again', field };
  }
  if (e && typeof e === 'object' && 'code' in e && (e as { code?: string }).code === 'P2002') return { ok: false, error: 'That value is already in use' };
  console.error('[marketing action]', e instanceof Error ? e.message : 'unknown error');
  return { ok: false, error: e instanceof Error && e.message.length < 400 ? e.message : 'Something went wrong. Please try again.' };
}

async function run<T = Msg>(perm: string, fn: (ctx: StaffContext) => Promise<T>): Promise<ActionResult<T>> {
  try {
    const ctx = await requireStaff(perm);
    return { ok: true, data: await fn(ctx) };
  } catch (e) {
    return fail(e);
  }
}

function assertBrand(ctx: StaffContext, brand: string) {
  if (!ctx.canBrand(brand)) throw new AuthError('You do not have access to this brand');
}

const brandZ = z.enum(['mruk', 'skywood']);
const channelZ = z.enum(['sms', 'whatsapp', 'email']);
const idZ = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/, 'Invalid id');
const textZ = (max: number, min = 0) => z.string().trim().min(min, min ? `Enter at least ${min} characters` : undefined).max(max, `Keep it under ${max} characters`);
const optInt = (min: number, max: number) =>
  z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(v)), z.number({ invalid_type_error: 'Enter a number' }).int('Whole numbers only').min(min).max(max).optional());

const audienceZ = z.object({
  type: z.enum(['subscribers', 'customers', 'all', 'upload']),
  /** Uploaded list (type "upload"); count/source are filled in on the server. */
  list: z.object({ id: idZ }).strip().optional(),
  exact: z.boolean().optional(),
  filters: z
    .object({
      boughtCategory: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^[a-z0-9-]{1,40}$/, 'Choose a category').optional()),
      lastOrderBeforeDays: optInt(1, 3650),
      minOrders: optInt(1, 1000),
      tier: z.preprocess((v) => (v === '' ? undefined : v), z.enum(LOYALTY_TIERS as [string, ...string[]]).optional()),
    })
    .default({}),
});

function revalidateMarketing() {
  revalidatePath('/admin', 'layout');
}

// Audience ------------------------------------------------------------------------------------------

export async function audienceCountAction(brand: string, channel: string, audience: unknown): Promise<ActionResult<{ count: number; optedOut: number; label: string }>> {
  return run('marketing', async (ctx) => {
    const b = brandZ.parse(brand);
    assertBrand(ctx, b);
    let a = audienceZ.parse(audience) as Audience;
    if (a.type === 'upload' && a.list?.id) {
      const l = await prisma.recipientList.findUnique({ where: { id: a.list.id }, select: { source: true, count: true } });
      if (l) a = { ...a, list: { id: a.list.id, count: l.count, source: l.source === 'csv' ? 'csv' : 'paste' } };
    }
    const r = await resolveAudience(b, channelZ.parse(channel), a);
    return { count: r.recipients.length, optedOut: r.optedOut, label: describeAudience(a) };
  });
}

// Campaigns ------------------------------------------------------------------------------------------

const EAT_OFFSET = '+03:00';

const campaignZ = z.object({
  brand: brandZ,
  name: textZ(80, 3),
  channel: channelZ,
  audience: audienceZ,
  message: textZ(1000, 5),
  subject: textZ(120).default(''),
  promoCode: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z0-9]{3,20}$/, 'Choose a promo code')).optional()),
  newCode: z
    .object({
      code: z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z0-9]{3,20}$/, 'Codes are 3–20 letters or digits')),
      percent: z.coerce.number().int('Whole numbers only').min(1, 'At least 1%').max(90, 'At most 90%'),
      expiresAt: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid end date').optional()),
    })
    .optional(),
  mode: z.enum(['draft', 'schedule', 'send']),
  scheduledAt: z.string().optional(),
  /** Upload numbers: "I confirm these people agreed to receive marketing SMS from <brand>". */
  consent: z.boolean().optional(),
});

/** Check an uploaded list for a new campaign and record the staff attestation (PDPA 2022). */
async function attachList(ctx: StaffContext, p: z.infer<typeof campaignZ>): Promise<Audience> {
  if (p.channel !== 'sms') throw new Error('Uploaded numbers can only receive SMS');
  if (!p.audience.list?.id) throw new Error('Paste or upload numbers first');
  if (p.consent !== true) throw new z.ZodError([{ code: 'custom', path: ['consent'], message: 'Confirm these people agreed to receive marketing SMS' }]);
  const l = await prisma.recipientList.findUnique({ where: { id: p.audience.list.id } });
  if (!l || l.purgedAt || l.brandKey !== p.brand) throw new Error('This list has expired or is for another brand. Upload the numbers again.');
  if (l.campaignId) throw new Error('This list is already used by another campaign. Upload the numbers again.');
  if (!l.count) throw new Error('The list has no numbers that can receive SMS');
  return { type: 'upload', filters: {}, list: { id: l.id, count: l.count, source: l.source === 'csv' ? 'csv' : 'paste' }, ...(p.audience.exact ? { exact: true } : {}) };
}

export async function saveCampaignAction(input: unknown): Promise<ActionResult<Msg & { id?: string }>> {
  return run('marketing.write', async (ctx) => {
    const p = campaignZ.parse(input);
    assertBrand(ctx, p.brand);
    if (p.channel === 'email' && !p.subject) throw new z.ZodError([{ code: 'custom', path: ['subject'], message: 'Add an email subject' }]);
    let code = p.promoCode ?? null;
    if (p.newCode) {
      if (!ctx.can('promos.write')) throw new AuthError('Creating promo codes needs the Promotions permission');
      const expiresAt = p.newCode.expiresAt ? new Date(`${p.newCode.expiresAt}T20:59:59Z`) : null; // 23:59 EAT
      if (expiresAt && expiresAt < new Date()) throw new Error('The promo code end date is in the past');
      const dc = await prisma.discountCode.create({ data: { code: p.newCode.code, percent: p.newCode.percent, brandKey: p.brand, active: true, expiresAt } });
      await audit(ctx.email, 'discount.create', 'DiscountCode', dc.id, { code: dc.code, percent: dc.percent, brandKey: p.brand, via: 'campaign' });
      code = dc.code;
    } else if (code && !(await usableCode(p.brand, code))) throw new Error(`Promo code ${code} is paused, expired or for another brand`);
    if (usesCode(p.message) && !code) throw new Error('The message uses {code}: choose or create a promo code');
    if (p.audience.exact) {
      const problem = exactProblem(p.channel, BRAND_NAMES[p.brand], p.message, !!code);
      if (problem) throw new Error(problem);
    }
    const upload = p.audience.type === 'upload';
    const audience = upload ? await attachList(ctx, p) : (p.audience as Audience);
    let scheduledAt: Date | null = null;
    if (p.mode === 'schedule') {
      if (!p.scheduledAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.scheduledAt)) throw new Error('Choose the date and time to send');
      scheduledAt = new Date(`${p.scheduledAt}:00${EAT_OFFSET}`);
      const ms = scheduledAt.getTime() - Date.now();
      if (!(ms > 60_000)) throw new Error('Choose a time at least a few minutes from now');
      if (ms > 120 * 86_400_000) throw new Error('Schedule at most 120 days ahead');
    }
    if (p.mode === 'send') await limit('campaign-send', 10, 3600, ctx.id);
    // Uploaded lists respect the sending window: "send now" outside it waits for the next window (cron).
    const deferred = upload && p.mode === 'send' && !inSendWindow(new Date(), sendWindow);
    if (deferred) scheduledAt = nextWindowStart(new Date(), sendWindow);
    const c = await prisma.campaign.create({
      data: {
        brandKey: p.brand,
        name: p.name,
        channel: p.channel,
        audience: audience as unknown as Prisma.InputJsonValue,
        message: p.message,
        subject: p.channel === 'email' ? p.subject : '',
        promoCode: code,
        status: p.mode === 'schedule' || deferred ? 'scheduled' : 'draft',
        scheduledAt,
        createdBy: ctx.email,
      },
    });
    if (upload) {
      const now = new Date();
      const n = await prisma.recipientList.updateMany({ where: { id: audience.list!.id, campaignId: null }, data: { campaignId: c.id, consentBy: ctx.email, consentAt: now } });
      if (!n.count) {
        await prisma.campaign.delete({ where: { id: c.id } });
        throw new Error('This list is already used by another campaign. Upload the numbers again.');
      }
      await audit(ctx.email, 'sms_list.attest', 'RecipientList', audience.list!.id, { brand: p.brand, campaignId: c.id, count: audience.list!.count ?? 0, source: audience.list!.source ?? 'paste', consentAt: now.toISOString() });
    }
    await audit(ctx.email, `campaign.${p.mode === 'schedule' || deferred ? 'schedule' : 'create'}`, 'Campaign', c.id, { brand: p.brand, channel: p.channel, audience: audience as unknown as Prisma.InputJsonValue, promoCode: code, scheduledAt: scheduledAt?.toISOString() ?? null });
    if (deferred) {
      revalidateMarketing();
      return { message: `Outside sending hours (${describeWindow(sendWindow)}): scheduled for ${scheduledAt!.toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'short' })}`, id: c.id };
    }
    if (p.mode === 'send') {
      let r: Awaited<ReturnType<typeof sendCampaign>>;
      try {
        r = await sendCampaign(c.id);
      } catch (e) {
        // The campaign and its list are saved: open it so staff can fix the problem and press Send now.
        if (!(e instanceof CampaignError)) throw e;
        revalidateMarketing();
        return { message: `Not finished. ${e.message}`, id: c.id };
      }
      await audit(ctx.email, 'campaign.send', 'Campaign', c.id, { ...r.stats, done: r.done });
      revalidateMarketing();
      return { message: r.done ? `Sent to ${r.stats.sent} of ${r.stats.targeted} recipients${r.stats.failed ? ` (${r.stats.failed} failed)` : ''}` : `Sending: ${r.stats.sent} so far; the rest go out in the next run`, id: c.id };
    }
    revalidateMarketing();
    return { message: p.mode === 'schedule' ? 'Campaign scheduled' : 'Draft saved', id: c.id };
  });
}

async function loadCampaign(ctx: StaffContext, id: string) {
  const c = await prisma.campaign.findUnique({ where: { id: idZ.parse(id) } });
  if (!c) throw new Error('Campaign not found');
  assertBrand(ctx, c.brandKey);
  return c;
}

export async function sendCampaignAction(id: string): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const c = await loadCampaign(ctx, id);
    if (!['draft', 'scheduled', 'sending'].includes(c.status)) throw new Error(`A ${c.status} campaign cannot be sent`);
    await limit('campaign-send', 10, 3600, ctx.id);
    const r = await sendCampaign(c.id);
    await audit(ctx.email, 'campaign.send', 'Campaign', c.id, { ...r.stats, done: r.done });
    revalidateMarketing();
    return { message: r.done ? `Sent to ${r.stats.sent} of ${r.stats.targeted} recipients` : `Sending: ${r.stats.sent} so far` };
  });
}

/** Keep a large campaign going in batches while staff watch the campaign page (status "sending" only). */
export async function continueCampaignAction(id: string): Promise<ActionResult<Msg & { done: boolean; sent: number; failed: number; targeted: number }>> {
  return run('marketing.write', async (ctx) => {
    const c = await loadCampaign(ctx, id);
    if (c.status !== 'sending') return { done: true, sent: 0, failed: 0, targeted: 0 };
    await limit('campaign-continue', 120, 3600, ctx.id);
    const r = await sendCampaign(c.id);
    if (r.done) await audit(ctx.email, 'campaign.send', 'Campaign', c.id, { ...r.stats, done: true, via: 'continue' });
    return { done: r.done, sent: r.stats.sent, failed: r.stats.failed, targeted: r.stats.targeted };
  });
}

export async function cancelCampaignAction(id: string): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const c = await loadCampaign(ctx, id);
    const r = await prisma.campaign.updateMany({ where: { id: c.id, status: { in: ['draft', 'scheduled'] } }, data: { status: 'cancelled' } });
    if (!r.count) throw new Error('Only drafts and scheduled campaigns can be cancelled');
    await audit(ctx.email, 'campaign.cancel', 'Campaign', c.id, { from: c.status });
    revalidateMarketing();
    return { message: 'Campaign cancelled' };
  });
}

export async function testSendAction(input: unknown): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const p = z.object({ brand: brandZ, channel: channelZ, to: z.string().trim().max(160), message: textZ(1000, 1), subject: textZ(120).default(''), promoCode: z.string().trim().toUpperCase().max(20).optional(), exact: z.boolean().default(false) }).parse(input);
    assertBrand(ctx, p.brand);
    const problem = p.exact ? exactProblem(p.channel, BRAND_NAMES[p.brand], p.message, !!p.promoCode) : null;
    if (problem) throw new Error(problem);
    const to = p.channel === 'email' ? normaliseEmail(p.to) : normalizeTzPhone(p.to);
    if (!to) throw new Error(p.channel === 'email' ? 'Enter a valid email address' : 'Enter a valid +255 mobile number');
    await limit('campaign-test', 10, 3600, ctx.id);
    const code = p.promoCode ? ((await usableCode(p.brand, p.promoCode))?.code ?? p.promoCode) : 'CODE';
    await testSend(p.brand, p.channel, to, p.message, p.subject, code, ctx.name, p.exact);
    await audit(ctx.email, 'campaign.test_send', 'Campaign', '', { brand: p.brand, channel: p.channel });
    return { message: 'Test message sent' };
  });
}

// Subscribers -------------------------------------------------------------------------------------

export async function unsubscribeSubscriberAction(id: string): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const s = await prisma.subscriber.findUnique({ where: { id: idZ.parse(id) } });
    if (!s) throw new Error('Subscriber not found');
    assertBrand(ctx, s.brandKey);
    await unsubscribeSubscriber(s.id);
    await audit(ctx.email, 'subscriber.unsubscribe', 'Subscriber', s.id, { brand: s.brandKey });
    revalidateMarketing();
    return { message: 'Unsubscribed' };
  });
}

// Loyalty ---------------------------------------------------------------------------------------------

export async function adjustLoyaltyAction(customerId: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const id = idZ.parse(customerId);
    const f = z
      .object({ brand: brandZ, points: z.coerce.number({ invalid_type_error: 'Enter a number' }).int('Whole numbers only').min(-1_000_000).max(1_000_000).refine((n) => n !== 0, 'Enter points to add (or a negative number to remove)'), reason: textZ(160, 3) })
      .parse(Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string')));
    assertBrand(ctx, f.brand);
    const c = await prisma.customer.findUnique({ where: { id }, select: { id: true, deletedAt: true } });
    if (!c || c.deletedAt) throw new Error('Customer not found');
    const row = await adjustPoints(c.id, f.brand, f.points, f.reason, ctx.name);
    await audit(ctx.email, 'loyalty.adjust', 'Customer', c.id, { brand: f.brand, points: f.points, ledgerId: row.id });
    revalidateMarketing();
    return { message: `${f.points > 0 ? '+' : ''}${f.points} points recorded` };
  });
}

// Upload numbers (bulk SMS) -----------------------------------------------------------------------------

export interface SmsListPreview {
  /** Set when the list was stored (valid numbers > 0 and the phone column is known). */
  listId?: string;
  source: 'paste' | 'csv';
  fileName: string;
  /** CSV only: detected columns; `ask` = more than one column could hold the phone number. */
  columns?: { headers: string[]; candidates: number[]; phoneCol: number | null; nameCol: number | null; ask: boolean };
  valid: number;
  invalidCount: number;
  invalid: InvalidRow[];
  duplicates: number;
  optedOut: number;
  hasNames: boolean;
}

const colZ = z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(v)), z.number().int().min(-1).max(200).optional());
const uploadZ = z.object({ brand: brandZ, source: z.enum(['paste', 'csv']), text: z.string().max(600_000, 'Paste at most 20,000 numbers').optional(), phoneCol: colZ, nameCol: colZ });

/**
 * Parse pasted numbers or a CSV on the server, validate (+255), de-duplicate and remove the brand's
 * opt-outs, then store them as a recipient list (never as subscribers). The file itself is not kept.
 */
export async function previewSmsListAction(fd: FormData): Promise<ActionResult<SmsListPreview>> {
  return run('marketing.write', async (ctx) => {
    const p = uploadZ.parse({ brand: fd.get('brand'), source: fd.get('source'), text: fd.get('text') ?? undefined, phoneCol: fd.get('phoneCol'), nameCol: fd.get('nameCol') });
    assertBrand(ctx, p.brand);
    await limit('sms-upload', 30, 3600, ctx.id);
    let rows: { line: number; phone: string; name?: string }[];
    let fileName = '';
    let columns: SmsListPreview['columns'];
    if (p.source === 'paste') {
      rows = parsePasted(p.text ?? '');
      if (!rows.length) throw new Error('Paste at least one number');
    } else {
      const file = fd.get('file');
      if (!(file instanceof File) || !file.size) throw new Error('Choose a .csv file');
      fileName = file.name.split(/[\\/]/).pop()!.replace(/[^\w .()-]/g, '').slice(0, 80);
      if (!/\.csv$/i.test(file.name)) throw new Error('Only .csv files are accepted (in Excel: File › Save as › CSV)');
      if (file.size > BULK_SMS_LIMITS.maxBytes) throw new Error('The file is larger than 2 MB');
      const text = await file.text();
      if (text.includes('\u0000')) throw new Error('This does not look like a CSV file (in Excel: File › Save as › CSV)');
      const grid = parseCsv(text);
      const det = detectColumns(grid);
      const width = det.headers.length;
      const phoneCol = p.phoneCol !== undefined && p.phoneCol >= 0 && p.phoneCol < width ? p.phoneCol : det.phoneCol;
      const nameCol = p.nameCol === -1 ? null : p.nameCol !== undefined && p.nameCol < width && p.nameCol !== phoneCol ? p.nameCol : det.nameCol !== phoneCol ? det.nameCol : null;
      columns = { headers: det.headers, candidates: det.candidates, phoneCol, nameCol, ask: det.phoneCol === null };
      if (grid.length - (det.hasHeader ? 1 : 0) > BULK_SMS_LIMITS.maxRows) throw new Error(`The file has more than ${BULK_SMS_LIMITS.maxRows.toLocaleString('en-US')} rows. Split it into smaller files.`);
      if (phoneCol === null) return { source: 'csv', fileName, columns, valid: 0, invalidCount: 0, invalid: [], duplicates: 0, optedOut: 0, hasNames: false };
      rows = csvRows(grid, { hasHeader: det.hasHeader, phoneCol, nameCol });
      if (!rows.length) throw new Error('The file has no data rows');
    }
    if (rows.length > BULK_SMS_LIMITS.maxRows) throw new Error(`At most ${BULK_SMS_LIMITS.maxRows.toLocaleString('en-US')} numbers at a time`);
    const list = buildList(rows);
    const blocked = [...(await suppressedPhones(p.brand, list.valid.map((v) => v.phone)))];
    const valid = list.valid.length - blocked.length;
    const stored = valid > 0 ? await createList(p.brand, { source: p.source, fileName, list, optedOut: blocked, createdBy: ctx.email }) : null;
    // Counts only: never numbers or the file name (it can contain a person's name).
    await audit(ctx.email, 'sms_list.upload', 'RecipientList', stored?.id ?? '', { brand: p.brand, source: p.source, rows: rows.length, valid, invalid: list.invalidCount, duplicates: list.duplicates, optedOut: blocked.length });
    return { listId: stored?.id, source: p.source, fileName, columns, valid, invalidCount: list.invalidCount, invalid: list.invalid, duplicates: list.duplicates, optedOut: blocked.length, hasNames: list.valid.some((v) => v.name) };
  });
}

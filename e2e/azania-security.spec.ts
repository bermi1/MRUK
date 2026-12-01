import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { APIRequestContext, BrowserContext, Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';
import { DB_URL, setPayLater } from './paylater';
import { staffSignIn } from './staff';

/**
 * Internal attack tests for Pay Later through the Azania Partner Advance API (mock bank).
 * Threat model: docs/security/AZANIA-THREAT-MODEL.md. Results: docs/security/PENTEST.md, "Azania Pay Later".
 * Server actions are captured once from the real UI, then replayed the way an attacker would.
 * Mock bank: OTP 123456; 0210000581234 limit 150,000; 0210000999999 limit 2,000,000;
 * 0210000888888 times out; 0210000000000 inactive; anything else unknown.
 */
const db = new PrismaClient({ datasources: { db: { url: DB_URL } } });
const PRODUCT = 'mruk-surface-pump'; // TZS 350,000
const ACCT_150K = '0210000581234';
const ACCT_2M = '0210000999999';
const ACCT_TIMEOUT = '0210000888888';
const ACCT_INACTIVE = '0210000000000';
const MOCK_ACCOUNTS = [ACCT_150K, ACCT_2M, ACCT_TIMEOUT, ACCT_INACTIVE, '0210000777777'];
const SW_FINANCE = 'e2e.finance.sw@skywood.co.tz';
const GENERIC = "We couldn't start Pay Later with these details. Check the account number, or choose another way to pay.";

test.describe.configure({ mode: 'serial' });

interface Captured {
  url: string;
  headers: Record<string, string>;
  body: string;
}
type Result = { ok: boolean; error?: string; code?: string; data?: Record<string, unknown>; raw: string };

const ids: { start?: Captured; verify?: Captured; confirm?: Captured } = {};
let total = 0;
let completedOrder = '';
let unknownOrder = '';

const phone = () => `+255754${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;
const key = () => randomUUID();

test.beforeAll(async ({ browser }, info) => {
  await db.rateLimit.deleteMany({});
  await setPayLater(browser, info.project.use.baseURL!, { mruk: true });
  await db.product.update({ where: { id: PRODUCT }, data: { stock: 200 } });
  const fin = await db.staffUser.findUniqueOrThrow({ where: { email: 'finance@mruk.co.tz' } });
  await db.staffUser.upsert({
    where: { email: SW_FINANCE },
    create: { email: SW_FINANCE, name: 'E2E Skywood Finance', passwordHash: fin.passwordHash, roleId: 'finance', brands: ['skywood'] },
    update: { passwordHash: fin.passwordHash, roleId: 'finance', brands: ['skywood'], active: true },
  });
});
test.beforeEach(async () => {
  await db.rateLimit.deleteMany({});
});
test.afterAll(async () => {
  await db.rateLimit.deleteMany({});
  await db.staffUser.deleteMany({ where: { email: SW_FINANCE } });
  await db.$disconnect();
});

// Capture and replay ----------------------------------------------------------------------------

function pick(h: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['next-action', 'next-router-state-tree', 'content-type', 'accept', 'origin']) if (h[k]) out[k] = h[k];
  return out;
}

async function capture(page: Page, match: (body: string) => boolean, trigger: () => Promise<unknown>, abort: boolean): Promise<Captured> {
  let got: Captured | null = null;
  const handler = async (route: Route) => {
    const r = route.request();
    const h = r.headers();
    const body = r.postData() ?? '';
    if (!got && r.method() === 'POST' && h['next-action'] && match(body)) {
      got = { url: r.url(), headers: pick(h), body };
      if (abort) return route.abort();
    }
    return route.fallback();
  };
  await page.route('**/*', handler);
  await trigger();
  await expect.poll(() => got !== null, { timeout: 15_000 }).toBe(true);
  await page.unroute('**/*', handler);
  return got!;
}

async function send(req: APIRequestContext, c: Captured, body: string, headers: Record<string, string> = {}): Promise<Result> {
  const res = await req.post(c.url, { headers: { ...c.headers, ...headers }, data: body });
  const raw = await res.text();
  const m = /\{"ok":(?:true|false).*\}/.exec(raw);
  if (!m) return { ok: false, error: `no action result (HTTP ${res.status()})`, raw };
  return { ...(JSON.parse(m[0]) as Omit<Result, 'raw'>), raw };
}
const call = (req: APIRequestContext, c: Captured, args: unknown[]) => send(req, c, JSON.stringify(args));
const confirmArgs = (over: Record<string, unknown>) => {
  const [brand, input] = JSON.parse(ids.confirm!.body) as [string, Record<string, unknown>];
  return [brand, { ...input, phone: phone(), idempotencyKey: key(), ...over }];
};

async function toPayLater(page: Page) {
  await page.goto(`/mruk/p/${PRODUCT}`);
  await page.getByRole('button', { name: '3 months' }).click();
  await page.getByTestId('buy-now').click();
  await expect(page).toHaveURL(/\/mruk\/checkout/);
  await page.locator('input[name=name]').fill('Security Tester');
  await page.locator('input[name=phone]').fill(phone());
  await page.locator('input[name=address]').fill('Plot 12, Mikocheni B, near the market');
  await page.getByTestId('consent').check();
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('paylater-step')).toBeVisible();
}

/** Real UI: account → code → verified; then capture (abort) the confirm call. Fills ids on first use. */
async function verifiedSession(page: Page, account: string): Promise<Captured> {
  await toPayLater(page);
  total = Number((await page.getByTestId('pl-order-total').textContent())!.replace(/\D/g, ''));
  await page.getByTestId('pl-account').fill(account);
  const sendCode = () => page.getByTestId('pl-send-code').click();
  if (ids.start) await sendCode();
  else ids.start = await capture(page, (b) => b.includes(account), sendCode, false);
  await expect(page.getByTestId('pl-otp')).toBeVisible();
  await page.getByTestId('pl-otp').fill('123456');
  const verify = () => page.getByTestId('pl-verify').click();
  if (ids.verify) await verify();
  else ids.verify = await capture(page, (b) => b.includes('123456'), verify, false);
  await expect(page.getByTestId('pl-limit')).toBeVisible();
  await page.getByTestId('pl-signature').fill('Security Tester');
  await page.getByTestId('pl-consent-0').check();
  await page.getByTestId('pl-consent-1').check();
  const c = await capture(page, (b) => b.includes('idempotencyKey'), () => page.getByTestId('pl-confirm').click(), true);
  ids.confirm ??= c;
  return c;
}

const loanCount = () => db.advanceLoan.count();
const loansFor = (p: string) => db.advanceLoan.findMany({ where: { order: { contactPhone: p } }, include: { order: true } });

// 1. Tampering: amount, tenor, split, total --------------------------------------------------------

test('AZ-T04/T05/T06 tampered loan amount, tenor and total are refused without a loan or a burnt token', async ({ page }) => {
  await verifiedSession(page, ACCT_150K);
  const req = page.request;
  // The verify response carries only the masked account and the limit: no token, no full account.
  const v = await call(req, ids.verify!, ['mruk', '000000']);
  expect(v.raw).not.toContain(ACCT_150K);
  expect(v.raw).not.toMatch(/MOCK\d{4}/);

  const before = await loanCount();
  const tampered: Record<string, unknown>[] = [
    { loanAmount: 150_001 }, // above the bank limit
    { loanAmount: total + 1 }, // above the order total (negative cash part)
    { loanAmount: 0 },
    { loanAmount: -50_000 },
    { loanAmount: 9_999 }, // below the minimum loan
    { loanAmount: 100_000.5 },
    { loanAmount: '1e5' },
    { loanAmount: '100000' },
    { loanAmount: null },
    { loanAmount: 1e12 },
    { tenorMonths: 6 },
    { tenorMonths: 12 },
    { tenorMonths: 0 },
    { tenorMonths: 4 },
    { tenorMonths: -1 },
    { tenorMonths: 1.5 },
    { tenorMonths: '3' },
    { expectedTotal: total - 50_000, loanAmount: 100_000 }, // price changed / client-side total
  ];
  for (const t of tampered) {
    const r = await call(req, ids.confirm!, confirmArgs({ loanAmount: 100_000, tenorMonths: 3, ...t }));
    expect(r.ok, `tampered ${JSON.stringify(t)} must be refused`).toBe(false);
  }
  expect(await loanCount()).toBe(before);

  // The verified session is still usable: an honest request goes through with the server's split.
  const p = phone();
  const ok = await call(req, ids.confirm!, confirmArgs({ loanAmount: 150_000, tenorMonths: 3, phone: p }));
  expect(ok.ok, ok.error).toBe(true);
  const [l] = await loansFor(p);
  expect(l).toMatchObject({ status: 'COMPLETED', amount: 150_000, cashAmount: total - 150_000, tenorMonths: 3 });
  completedOrder = l!.order.number;
});

// 2. Replay, idempotency key, IDOR -------------------------------------------------------------------

test('AZ-T17/T01 replayed confirm: same key is idempotent for its owner only; new key needs a new verification', async ({ page, browser, baseURL }) => {
  test.skip(!completedOrder, 'needs the purchase above');
  const l = await db.advanceLoan.findFirstOrThrow({ where: { order: { number: completedOrder } }, include: { order: true } });
  const [brand, input] = JSON.parse(ids.confirm!.body) as [string, Record<string, unknown>];
  const before = await loanCount();

  // Same browser, same key and phone: the original outcome, no second loan.
  await page.goto('/mruk');
  const again = await call(page.request, ids.confirm!, [brand, { ...input, phone: l.order.contactPhone, idempotencyKey: l.idempotencyKey }]);
  expect(again.ok).toBe(true);
  expect(String(again.data?.redirect)).toContain(completedOrder);

  // New key after success: the single-use token is gone.
  const fresh = await call(page.request, ids.confirm!, confirmArgs({ loanAmount: 100_000, tenorMonths: 3 }));
  expect(fresh.ok).toBe(false);

  // Customer B (other browser, other phone) with A's idempotency key must not get A's signed order link.
  const ctxB = await browser.newContext({ baseURL });
  try {
    const b = await call(ctxB.request, ids.confirm!, [brand, { ...input, phone: phone(), idempotencyKey: l.idempotencyKey }]);
    expect(b.ok).toBe(false);
    expect(b.raw).not.toContain(completedOrder);
    // And A's order page needs A's signed token.
    const res = await ctxB.request.get(`/mruk/order/${completedOrder}`);
    expect(await res.text()).not.toContain(l.order.contactName);
  } finally {
    await ctxB.close();
  }
  expect(await loanCount()).toBe(before);
});

// 3. Double submit and token reuse -------------------------------------------------------------------

test('AZ-T16 three concurrent confirms on one verified session create exactly one loan', async ({ page }) => {
  await verifiedSession(page, ACCT_2M);
  const p = phone();
  const rs = await Promise.all([0, 1, 2].map(() => call(page.request, ids.confirm!, confirmArgs({ loanAmount: 200_000, tenorMonths: 1, phone: p }))));
  expect(rs.filter((r) => r.ok)).toHaveLength(1);
  const loans = await loansFor(p);
  expect(loans).toHaveLength(1);
  expect(loans[0]!.status).toBe('COMPLETED');
});

test('AZ-T02 verification cookie copied to a second browser with its own cart: the token books at most one loan', async ({ page, browser, baseURL }) => {
  await verifiedSession(page, ACCT_2M);
  const pl = (await page.context().cookies()).find((c) => c.name === 'bt_pl');
  expect(pl).toBeTruthy();
  const ctxB: BrowserContext = await browser.newContext({ baseURL });
  try {
    const pageB = await ctxB.newPage();
    await pageB.goto(`/mruk/p/${PRODUCT}`);
    await pageB.getByRole('button', { name: '3 months' }).click();
    await pageB.getByTestId('buy-now').click();
    await expect(pageB).toHaveURL(/\/mruk\/checkout/);
    await ctxB.addCookies([pl!]);
    const pa = phone();
    const pb = phone();
    const before = await loanCount();
    const [ra, rb] = await Promise.all([
      call(page.request, ids.confirm!, confirmArgs({ loanAmount: 200_000, tenorMonths: 1, phone: pa })),
      call(ctxB.request, ids.confirm!, confirmArgs({ loanAmount: 200_000, tenorMonths: 1, phone: pb })),
    ]);
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
    // Server-side single use: the loser never creates an order or a loan row (no second bank call).
    expect(await loanCount()).toBe(before + 1);
  } finally {
    await ctxB.close();
  }
});

// 4. OTP brute force, SMS flooding, enumeration ------------------------------------------------------

test('AZ-T14 OTP guessing is capped per account across fresh codes', async ({ page }) => {
  test.skip(!ids.start || !ids.verify, 'needs captured actions');
  await page.goto('/mruk');
  const r0 = await call(page.request, ids.start!, ['mruk', ACCT_150K]);
  expect(r0.ok, r0.error).toBe(true);
  const codes: (string | undefined)[] = [];
  for (let i = 0; i < 5; i++) codes.push((await call(page.request, ids.verify!, ['mruk', String(100000 + i)])).code);
  expect(codes.slice(0, 4)).toEqual(['otpWrong', 'otpWrong', 'otpWrong', 'otpWrong']);
  expect(codes[4]).toBe('otpTooMany');
  // A fresh code (cookie cleared to skip the resend wait) does not reset the guess budget: even the right code is refused.
  await page.context().clearCookies({ name: 'bt_pl' });
  const r1 = await call(page.request, ids.start!, ['mruk', ACCT_150K]);
  expect(r1.ok, r1.error).toBe(true);
  const right = await call(page.request, ids.verify!, ['mruk', '123456']);
  expect(right.ok).toBe(false);
  expect(right.code).toBe('otpTooMany');
});

test('AZ-T13 SMS flooding: check-user limited per account and per client', async ({ page }) => {
  test.skip(!ids.start, 'needs captured actions');
  await page.goto('/mruk');
  const out: (string | undefined)[] = [];
  for (let i = 0; i < 4; i++) {
    await page.context().clearCookies({ name: 'bt_pl' });
    const r = await call(page.request, ids.start!, ['mruk', ACCT_2M]);
    out.push(r.ok ? 'sent' : r.code);
  }
  expect(out).toEqual(['sent', 'sent', 'sent', 'rateLimited']);
  // Resend inside 60 s with the cookie kept: refused before any SMS.
  await db.rateLimit.deleteMany({});
  await call(page.request, ids.start!, ['mruk', ACCT_150K]);
  expect((await call(page.request, ids.start!, ['mruk', ACCT_150K])).code).toBe('resendWait');
  // Per client: 10 per hour whatever the account.
  await db.rateLimit.deleteMany({});
  const codes: (string | undefined)[] = [];
  for (let i = 0; i < 11; i++) codes.push((await call(page.request, ids.start!, ['mruk', `0219${String(i).padStart(9, '0')}`])).code);
  expect(codes.slice(0, 10).every((c) => c === 'generic')).toBe(true);
  expect(codes[10]).toBe('rateLimited');
});

test('AZ-T11/T10 no account enumeration: unknown and inactive accounts get the same generic message', async ({ page }) => {
  test.skip(!ids.start, 'needs captured actions');
  await page.goto('/mruk');
  const unknown = await call(page.request, ids.start!, ['mruk', '0219999999991']);
  const inactive = await call(page.request, ids.start!, ['mruk', ACCT_INACTIVE]);
  for (const r of [unknown, inactive]) {
    expect(r.ok).toBe(false);
    expect(r.error).toBe(GENERIC);
    expect(r.raw).not.toMatch(/not found|inactive|1000|errorDescription/i);
  }
  // Rate-limited answers are identical for existing and unknown accounts.
  await db.rateLimit.deleteMany({});
  for (let i = 0; i < 3; i++) {
    await page.context().clearCookies({ name: 'bt_pl' });
    await call(page.request, ids.start!, ['mruk', ACCT_2M]);
    await call(page.request, ids.start!, ['mruk', '0219999999992']);
  }
  await page.context().clearCookies({ name: 'bt_pl' });
  const a = await call(page.request, ids.start!, ['mruk', ACCT_2M]);
  const b = await call(page.request, ids.start!, ['mruk', '0219999999992']);
  expect(a.error).toBe(b.error);
});

test('AZ-T23 server action with a foreign Origin is refused', async ({ page }) => {
  test.skip(!ids.start, 'needs captured actions');
  await page.goto('/mruk');
  const r = await send(page.request, ids.start!, JSON.stringify(['mruk', ACCT_2M]), { origin: 'https://evil.example' });
  expect(r.ok).toBe(false);
});

// 5. Timeout → needs bank check, no retry -----------------------------------------------------------

test('AZ-T18 timeout: loan UNKNOWN, one bank request, a repeat never calls the bank again', async ({ page }) => {
  await verifiedSession(page, ACCT_TIMEOUT);
  const p = phone();
  const args = confirmArgs({ loanAmount: 200_000, tenorMonths: 3, phone: p });
  const r = await call(page.request, ids.confirm!, args);
  expect(r.ok, r.error).toBe(true);
  expect(r.data?.status).toBe('UNKNOWN');
  const [l] = await loansFor(p);
  expect(l!.status).toBe('UNKNOWN');
  expect(l!.order.status).toBe('bank_review');
  unknownOrder = l!.order.number;
  const sent = () => db.auditLog.count({ where: { entity: 'AdvanceLoan', entityId: l!.id, action: 'paylater.loan_request', diff: { path: ['outcome'], equals: 'sent' } } });
  expect(await sent()).toBe(1);
  // Same click again (same key): the saved outcome, no new bank request.
  const again = await call(page.request, ids.confirm!, args);
  expect(again.data?.status).toBe('UNKNOWN');
  expect(await sent()).toBe(1);
  expect(await db.advanceLoan.count({ where: { order: { contactPhone: p } } })).toBe(1);
});

// 6. Admin: settlement double-marking and RBAC ------------------------------------------------------

test('AZ-T20/T21 settlement: one transition under concurrency; other roles, other brands and customers refused', async ({ page, browser, baseURL }) => {
  test.skip(!completedOrder || !unknownOrder, 'needs the purchases above');
  const s = await db.loanSettlement.findFirstOrThrow({ where: { loan: { order: { number: completedOrder } }, kind: 'LOAN' } });
  expect(s.status).toBe('AWAITING');
  await staffSignIn(page, 'bernard@bermitechs.com');
  await page.goto('/admin/settlements');
  const row = page.getByTestId(`settle-row-${completedOrder}-LOAN`);
  await row.getByLabel('Reference').fill('AZ-SEC-TRF-1');
  const settle = await capture(page, (b) => b.includes('AZ-SEC-TRF-1'), () => row.getByRole('button', { name: 'Settled' }).click(), true);
  await page.reload(); // an aborted server action leaves the client in an error state
  const unk = page.getByTestId(`unknown-${unknownOrder}`);
  await unk.getByLabel('Loan ID').fill('AZLN-SEC-1');
  await unk.getByLabel('CBS reference').fill('CBS-SEC-1');
  const resolve = await capture(page, (b) => b.includes('AZLN-SEC-1'), () => unk.getByRole('button', { name: 'Booked by Azania' }).click(), true);

  // Other identities first: nothing may change.
  const as = async (email: string | null, c: Captured) => {
    const ctx = await browser.newContext({ baseURL });
    try {
      if (email) await staffSignIn(await ctx.newPage(), email);
      return await send(ctx.request, c, c.body);
    } finally {
      await ctx.close();
    }
  };
  for (const who of [null, 'daudi@mruk.co.tz', 'zawadi@mruk.co.tz', SW_FINANCE]) {
    expect((await as(who, settle)).ok, `settle as ${who}`).toBe(false);
    expect((await as(who, resolve)).ok, `resolve as ${who}`).toBe(false);
  }
  expect((await db.loanSettlement.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('AWAITING');
  expect((await db.advanceLoan.findFirstOrThrow({ where: { order: { number: unknownOrder } } })).status).toBe('UNKNOWN');

  // Owner: two concurrent "mark settled" → one transition, one audit entry.
  const rs = await Promise.all([send(page.request, settle, settle.body), send(page.request, settle, settle.body)]);
  expect(rs.filter((r) => r.ok)).toHaveLength(1);
  expect(await db.auditLog.count({ where: { action: 'settlement.settled', entityId: s.id } })).toBe(1);
  expect((await db.loanSettlement.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('SETTLED');
  // A later replay is refused (SETTLED is final).
  expect((await send(page.request, settle, settle.body)).ok).toBe(false);
  // Resolving the bank check twice: one completion, one settlement item.
  const rr = await Promise.all([send(page.request, resolve, resolve.body), send(page.request, resolve, resolve.body)]);
  expect(rr.filter((r) => r.ok)).toHaveLength(1);
  const u = await db.advanceLoan.findFirstOrThrow({ where: { order: { number: unknownOrder } }, include: { settlements: true } });
  expect(u.status).toBe('COMPLETED');
  expect(u.settlements).toHaveLength(1);
  // A completed loan cannot be "resolved" again.
  expect((await send(page.request, resolve, resolve.body)).ok).toBe(false);
  // Finance exports need the permission.
  const ctx = await browser.newContext({ baseURL });
  try {
    await staffSignIn(await ctx.newPage(), 'daudi@mruk.co.tz');
    expect((await ctx.request.get('/api/admin/settlements/csv')).status()).toBe(403);
    expect((await ctx.request.get('/api/admin/loans')).status()).toBe(403);
  } finally {
    await ctx.close();
  }
});

// 7. Secrets and PII --------------------------------------------------------------------------------

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

test('AZ-T09 client bundles carry no partner credential, bank client or mock test accounts', async () => {
  const dir = resolve(process.cwd(), 'apps/web/.next/static');
  const files = filesUnder(dir).filter((f) => /\.(js|css|json|html|txt)$/.test(f));
  expect(files.length).toBeGreaterThan(0);
  const needles = ['spPassword', 'AZANIA_SP_PASSWORD', 'AZANIA_SP_ID', 'otp-verification', 'loan-request', ...MOCK_ACCOUNTS];
  const secret = process.env.AZANIA_SP_PASSWORD;
  if (secret && secret.length >= 6) needles.push(secret);
  const hits: string[] = [];
  for (const f of files) {
    const txt = readFileSync(f, 'utf8');
    for (const n of needles) if (txt.includes(n)) hits.push(`${f.slice(dir.length)}: ${n === secret ? '<AZANIA_SP_PASSWORD value>' : n}`);
  }
  expect(hits).toEqual([]);
});

test('AZ-T10 server log of this run has no account numbers, OTPs, tokens or partner password', async () => {
  const log = process.env.E2E_SERVER_LOG;
  test.skip(!log || !existsSync(log), 'set E2E_SERVER_LOG to the next start log file');
  const txt = readFileSync(log!, 'utf8');
  for (const n of [...MOCK_ACCOUNTS, '"otp"', '123456', 'spPassword', 'verificationToken']) expect(txt, n).not.toContain(n);
  expect(txt).not.toMatch(/MOCK\d{4}[A-Z0-9]{6,}/);
});

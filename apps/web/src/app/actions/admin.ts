'use server';

/**
 * Commerce OS admin server actions. Every mutation:
 * requireStaff(permission) → brand scope check → zod validation → change → audit() (no PII in diffs).
 */
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { aboutView, refreshCatalog } from '@/server/catalog';
import { cookies } from 'next/headers';
import { redirect, unstable_rethrow } from 'next/navigation';
import QRCode from 'qrcode';
import { z } from 'zod';
import { hashPassword, prisma, type Prisma } from '@bt/db';
import { ORDER_STATUSES, transitionPermission, type OrderStatus } from '@bt/core';
import type { ActionResult } from '@/lib/types';
import { AuthError, beginTotpEnrolment, changeOwnStaffPassword, requireStaff, staff2faRequired, staffLogout, staffPasswordLogin, verifyStaffTotp, type StaffContext } from '@/server/auth';
import { audit } from '@/server/audit';
import { integrations } from '@/server/integrations';
import { advanceLifecycle, CheckoutError, createShopSale, decideAdvance, invoiceLink, requestBankDecision, transitionOrder, editOrderItems } from '@/server/orders';
import { env } from '@/server/env';
import { limit } from '@/server/ratelimit';
import { AMBASSADOR_DEFAULTS, ambassadorTotals, effectivePermissions, permissionOverrides, rolePermissions, normaliseCode, normalizeTzPhone, REGIONS, SHOP_PAYMENT_METHODS, splitRoles, suggestAmbassadorCode } from '@bt/core';
import { RateLimitError } from '@/server/ratelimit';
import { setPayLater } from '@/server/paylater';
import { recordPayLaterReturn, resolveUnknownLoan, setSettlementStatus } from '@/server/azania-advance';
import { BRAND_COOKIE, BRANCH_COOKIE, filterCookieValue, newOrdersSnapshot, ticketIssueScope } from '@/server/admin/context';
import { storePublicImage, storePublicMedia, UploadError } from '@/server/admin/files';
import { assignEntityTasks, checkPhotos, checkStock, emitTaskEvent } from '@/server/tasks';

type Msg = { message?: string };

function fail(e: unknown): { ok: false; error: string; field?: string } {
  unstable_rethrow(e);
  if (e instanceof AuthError || e instanceof RateLimitError || e instanceof UploadError) return { ok: false, error: e.message };
  if (e instanceof CheckoutError) return { ok: false, error: e.message, field: e.field };
  if (e instanceof z.ZodError) {
    const i = e.issues[0];
    const field = String(i?.path[0] ?? '');
    return { ok: false, error: i ? `${field ? `${field}: ` : ''}${i.message}` : 'Check the form and try again', field };
  }
  if (e && typeof e === 'object' && 'code' in e && (e as { code?: string }).code === 'P2002') return { ok: false, error: 'That value is already in use' };
  console.error('[admin action]', e instanceof Error ? e.message : 'unknown error');
  return { ok: false, error: e instanceof Error && e.message.length < 160 ? e.message : 'Something went wrong. Please try again.' };
}

async function run<T = Msg>(perm: string, fn: (ctx: StaffContext) => Promise<T>): Promise<ActionResult<T>> {
  try {
    const ctx = await requireStaff(perm);
    const data = await fn(ctx);
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}

function assertBrand(ctx: StaffContext, brand: string) {
  if (!ctx.canBrand(brand)) throw new AuthError('You do not have access to this brand');
}

/** String fields of a FormData (files excluded). */
function fields(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === 'string' && !(k in out)) out[k] = v;
  return out;
}

const brandZ = z.enum(['mruk', 'skywood']);
const idZ = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/, 'Invalid id');
const intZ = (min: number, max: number) =>
  z.coerce
    .number({ invalid_type_error: 'Enter a number' })
    .int('Whole numbers only')
    .min(min, `Enter ${min.toLocaleString('en-US')} or more`)
    .max(max, `Enter ${max.toLocaleString('en-US')} or less`);
const textZ = (max: number, min = 0) => z.string().trim().min(min, min ? `Enter at least ${min} characters` : undefined).max(max, `Keep it under ${max} characters`);
const checkbox = (v: string | undefined) => v === 'on' || v === 'true' || v === '1';

function revalidateAdmin() {
  revalidatePath('/admin', 'layout');
}
/** Storefront-visible change: CMS, price, stock, photos, promos. */
function revalidateStore() {
  refreshCatalog();
  revalidatePath('/', 'layout');
}

// Sign-in ------------------------------------------------------------------------------

export async function staffLoginAction(email: string, password: string): Promise<ActionResult<{ next: 'totp' | 'enrol' | 'done' }>> {
  try {
    const p = z.object({ email: z.string().trim().email('Enter your work email').max(160), password: z.string().min(1, 'Enter your password').max(200) }).parse({ email, password });
    return { ok: true, data: { next: await staffPasswordLogin(p.email, p.password) } };
  } catch (e) {
    return fail(e);
  }
}

export async function beginEnrolAction(): Promise<ActionResult<{ secret: string; qr: string }>> {
  try {
    const { secret, otpauth } = await beginTotpEnrolment();
    const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 360, errorCorrectionLevel: 'M' });
    return { ok: true, data: { secret, qr } };
  } catch (e) {
    return fail(e);
  }
}

export async function verifyTotpAction(code: string): Promise<ActionResult> {
  try {
    await verifyStaffTotp(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app').parse(code.replace(/\s/g, '')));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function staffLogoutAction() {
  await staffLogout();
  redirect('/admin/login');
}

// Header filters -------------------------------------------------------------------------

export async function setAdminFilterAction(kind: 'brand' | 'branch', value: string): Promise<ActionResult> {
  try {
    const ctx = await requireStaff();
    const k = z.enum(['brand', 'branch']).parse(kind);
    const v = k === 'brand' ? z.enum(['all', 'mruk', 'skywood']).parse(value) : z.string().regex(/^[A-Za-z .'-]{2,40}$|^all$/).parse(value);
    (await cookies()).set(k === 'brand' ? BRAND_COOKIE : BRANCH_COOKIE, filterCookieValue(ctx, v), { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 365 * 86400, secure: process.env.NODE_ENV === 'production' });
    revalidateAdmin();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// Orders ---------------------------------------------------------------------------------

/** Poll for the new-order alert (read only). */
export async function newOrdersAction(): Promise<ActionResult<{ count: number; latest: string | null }>> {
  return run('orders', (ctx) => newOrdersSnapshot(ctx));
}

const orderNoZ = z.string().regex(/^[A-Z]{2}-\d{3,8}$/, 'Invalid order number');

const STATUS_DONE: Partial<Record<OrderStatus, string>> = {
  confirmed: 'confirmed, invoice created',
  approved: 'cleared for dispatch',
  packed: 'marked packed',
  out_for_delivery: 'dispatched',
  delivered: 'marked delivered',
  cancelled: 'cancelled',
  placed: 'sent back to the Order desk',
};

/** Finance "Payment received" form: full order total (no partial payments), method, reference. */
const receivedZ = z
  .object({
    amount: intZ(1, 1_000_000_000),
    via: z.enum(['cash', 'bank_transfer', 'other'], { errorMap: () => ({ message: 'Choose how the payment was received' }) }),
    reference: z.string().trim().max(60, 'Keep the reference under 60 characters').regex(/^[A-Za-z0-9 ./:#_-]*$/, 'Use letters, numbers and - / . : # only'),
  })
  .refine((v) => v.via !== 'bank_transfer' || v.reference.length > 0, { path: ['reference'], message: 'Enter the bank transfer reference' });

async function doTransition(ctx: StaffContext, number: string, to: string, received?: z.infer<typeof receivedZ>): Promise<Msg> {
  const n = orderNoZ.parse(number);
  const st = z.enum(ORDER_STATUSES).parse(to) as OrderStatus;
  const o = await prisma.order.findUnique({ where: { number: n }, select: { brandKey: true, status: true, paymentMethod: true, payments: { where: { status: 'captured' }, select: { id: true } } } });
  if (!o) throw new Error('Order not found');
  assertBrand(ctx, o.brandKey);
  // Each step belongs to one team: Order desk confirms, Finance approves payment, Storekeeper dispatches.
  const need = transitionPermission(o.status as OrderStatus, st);
  if (!ctx.can(need)) throw new AuthError(`Your role (${ctx.roleName}) cannot do this step`);
  // DEFAULT rule: a paid order (money captured) is cancelled and refunded only by Finance or management, not the Storekeeper.
  if (st === 'cancelled' && o.payments.length && !ctx.can('payments.approve')) throw new AuthError('A paid order can only be cancelled by Finance or management');
  const financePaid = st === 'approved' && o.status === 'confirmed' && o.paymentMethod !== 'pay_on_delivery';
  if (financePaid && !received) throw new Error('Use the Payment received form');
  const via = received ? { cash: 'cash', bank_transfer: 'bank transfer', other: 'other' }[received.via] : '';
  const note =
    st === 'placed'
      ? `Not paid: sent back to the Order desk by ${ctx.name}`
      : financePaid && received
        ? `Payment received: ${received.amount.toLocaleString('en-US')} TZS by ${via}${received.reference ? ` (ref ${received.reference})` : ''} · ${ctx.name}`
        : `Updated by ${ctx.name}`;
  await transitionOrder(n, st, ctx.name, note.slice(0, 300), financePaid ? received : undefined);
  await audit(ctx.email, 'order.status', 'Order', n, { from: o.status, to: st, ...(financePaid && received ? { payment: { amount: received.amount, via: received.via, reference: received.reference } } : {}) });
  revalidateAdmin();
  revalidateStore();
  return { message: `Order ${n} ${STATUS_DONE[st] ?? 'updated'}` };
}

export async function transitionOrderAction(number: string, to: string): Promise<ActionResult<Msg>> {
  return run('orders', (ctx) => doTransition(ctx, number, to));
}

/** Finance: record a payment seen (cash, bank transfer) and clear a confirmed order for dispatch. */
export async function receivePaymentAction(number: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('payments.approve', async (ctx) => {
    const f = fields(fd);
    const received = receivedZ.parse({ amount: (f.amount ?? '').replace(/[,\s]/g, ''), via: f.via, reference: f.reference ?? '' });
    return doTransition(ctx, number, 'approved', received);
  });
}

/** Order desk: change the products of a new order after calling the customer (website prices only). */
export async function editOrderItemsAction(number: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('orders.confirm', async (ctx) => {
    const n = orderNoZ.parse(number);
    const o = await prisma.order.findUnique({ where: { number: n }, select: { brandKey: true, items: { select: { productId: true } } } });
    if (!o) throw new Error('Order not found');
    assertBrand(ctx, o.brandKey);
    const f = fields(fd);
    const lines = o.items.map((i) => ({ productId: i.productId, qty: intZ(0, 20).parse(f[`qty_${i.productId}`] ?? '0') }));
    const add = (f.add_product ?? '').trim();
    if (add) lines.push({ productId: idZ.parse(add), qty: intZ(1, 20).parse(f.add_qty || '1') });
    const changes = await editOrderItems(n, lines, ctx.name);
    if (!changes.length) return { message: 'Nothing changed' };
    await audit(ctx.email, 'order.items', 'Order', n, { changes });
    revalidateAdmin();
    revalidateStore();
    return { message: `Order ${n} updated: ${changes.join(', ')}` };
  });
}

// Salary Advance -------------------------------------------------------------------------

async function loadApp(ctx: StaffContext, id: string) {
  const a = await prisma.salaryAdvanceApplication.findUnique({ where: { id: idZ.parse(id) }, include: { order: { select: { brandKey: true, number: true } }, schedule: { orderBy: { n: 'asc' } } } });
  if (!a) throw new Error('Application not found');
  assertBrand(ctx, a.order.brandKey);
  return a;
}

export async function bankDecisionAction(id: string): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const a = await loadApp(ctx, id);
    if (a.status !== 'submitted') throw new Error('Only submitted applications can be sent for a decision');
    const d = await requestBankDecision(a.id, integrations.bank.name);
    await audit(ctx.email, 'advance.bank_decision', 'SalaryAdvanceApplication', a.id, { order: a.order.number, result: d.status });
    revalidateAdmin();
    if (d.status === 'rejected') revalidateStore(); // reserved stock returned
    return { message: d.status === 'pending' ? 'Azania Bank is still reviewing this application' : `Azania Bank ${d.status === 'approved' ? 'approved' : 'declined'} the application. ${d.note}` };
  });
}

export async function decideAdvanceAction(id: string, decision: 'approved' | 'rejected', fd: FormData): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const a = await loadApp(ctx, id);
    const dec = z.enum(['approved', 'rejected']).parse(decision);
    if (a.status !== 'submitted') throw new Error('This application has already been decided. Reload the page.');
    const note = textZ(300, dec === 'rejected' ? 3 : 0).parse(fields(fd).note ?? '');
    await decideAdvance(a.id, dec, ctx.name, note || `Manual ${dec === 'approved' ? 'approval' : 'decision'} by ${ctx.name}`);
    await audit(ctx.email, `advance.${dec}`, 'SalaryAdvanceApplication', a.id, { order: a.order.number, manual: true });
    revalidateAdmin();
    if (dec === 'rejected') revalidateStore(); // reserved stock returned
    return { message: dec === 'approved' ? 'Application approved' : 'Application rejected' };
  });
}

export async function advanceLifecycleAction(id: string, to: 'disbursed' | 'repaying' | 'closed'): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const a = await loadApp(ctx, id);
    const st = z.enum(['disbursed', 'repaying', 'closed']).parse(to);
    await advanceLifecycle(a.id, st, ctx.name);
    await audit(ctx.email, `advance.${st}`, 'SalaryAdvanceApplication', a.id, { from: a.status, to: st });
    revalidateAdmin();
    return { message: `Marked ${st}` };
  });
}

export async function instalmentPaidAction(id: string, n: number): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const a = await loadApp(ctx, id);
    const k = intZ(1, 60).parse(n);
    if (!['disbursed', 'repaying'].includes(a.status)) throw new Error('Instalments can be recorded once the advance is disbursed');
    const row = a.schedule.find((s) => s.n === k);
    if (!row) throw new Error('Instalment not found');
    if (row.paidAt) throw new Error('This instalment is already marked paid');
    await prisma.instalmentSchedule.update({ where: { id: row.id }, data: { paidAt: new Date() } });
    if (a.status === 'disbursed') await advanceLifecycle(a.id, 'repaying', ctx.name);
    const remaining = a.schedule.filter((s) => !s.paidAt && s.n !== k).length;
    if (remaining === 0) await advanceLifecycle(a.id, 'closed', ctx.name);
    await audit(ctx.email, 'advance.instalment_paid', 'SalaryAdvanceApplication', a.id, { n: k, closed: remaining === 0 });
    revalidateAdmin();
    return { message: remaining === 0 ? 'Final instalment recorded. Advance closed.' : `Instalment ${k} recorded` };
  });
}

// Invoices -------------------------------------------------------------------------------

export async function invoiceStatusAction(number: string, status: 'paid' | 'void'): Promise<ActionResult<Msg>> {
  return run('invoices.write', async (ctx) => {
    const no = z.string().regex(/^INV-\d{4}-\d{3,8}$/).parse(number);
    const st = z.enum(['paid', 'void']).parse(status);
    const inv = await prisma.invoice.findUnique({ where: { number: no }, include: { order: { select: { brandKey: true } } } });
    if (!inv) throw new Error('Invoice not found');
    assertBrand(ctx, inv.order.brandKey);
    const allowed: Record<string, string[]> = { issued: ['paid', 'void'], paid: ['void'], void: [] };
    if (!allowed[inv.status]?.includes(st)) throw new Error(`An ${inv.status} invoice cannot be marked ${st}`);
    await prisma.invoice.update({ where: { id: inv.id }, data: { status: st } });
    // Paid by hand (cash, transfer): the order's pending payment is recorded as received too.
    if (st === 'paid') await prisma.payment.updateMany({ where: { orderId: inv.orderId, status: 'pending' }, data: { status: 'captured', reference: `PAID-${inv.number}` } });
    await audit(ctx.email, `invoice.${st}`, 'Invoice', no, { from: inv.status, to: st });
    revalidateAdmin();
    return { message: `Invoice marked ${st}` };
  });
}

const saleZ = z.object({
  brand: brandZ,
  name: textZ(120, 2),
  phone: z.string().trim().min(9, 'Enter the customer\'s mobile number').max(20),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email or leave it empty').max(160)]).default(''),
  region: z.enum(REGIONS.map((r) => r.name) as [string, ...string[]], { errorMap: () => ({ message: 'Choose a region' }) }),
  address: textZ(240).default(''),
  lines: z.array(z.object({ productId: idZ, qty: intZ(1, 1000) })).min(1, 'Add at least one item').max(30, 'At most 30 lines'),
  discount: intZ(0, 500_000_000).default(0),
  deliveryFee: intZ(0, 5_000_000).default(0),
  method: z.enum(SHOP_PAYMENT_METHODS, { errorMap: () => ({ message: 'Choose how the customer pays' }) }),
  paid: z.boolean(),
  collected: z.boolean(),
});

/** Admin › Invoices › Create invoice: a walk-in or phone sale with its tax invoice. */
export async function createInvoiceAction(input: unknown): Promise<ActionResult<Msg & { invoice?: string; order?: string }>> {
  return run('invoices.write', async (ctx) => {
    const p = saleZ.parse(input);
    assertBrand(ctx, p.brand);
    const r = await createShopSale(p, ctx.name);
    await audit(ctx.email, 'invoice.create', 'Invoice', r.invoice, { order: r.number, brand: p.brand, total: r.total, paid: p.paid, collected: p.collected, lines: p.lines.length });
    revalidateAdmin();
    revalidateStore(); // stock changed
    return { message: `Invoice ${r.invoice} created for order ${r.number}`, invoice: r.invoice, order: r.number };
  });
}

/** Send the customer a link to their invoice PDF (mock adapters until real credentials are set). */
export async function sendInvoiceAction(number: string, channel: string): Promise<ActionResult<Msg>> {
  return run('invoices', async (ctx) => {
    const no = z.string().regex(/^INV-\d{4}-\d{3,8}$/).parse(number);
    const ch = z.enum(['sms', 'whatsapp', 'email']).parse(channel);
    const inv = await prisma.invoice.findUnique({ where: { number: no }, include: { order: { select: { number: true, brandKey: true, contactPhone: true, contactEmail: true, contactName: true } } } });
    if (!inv) throw new Error('Invoice not found');
    assertBrand(ctx, inv.order.brandKey);
    if (inv.status === 'void') throw new Error('A void invoice cannot be sent');
    await limit('invoice-send', 30, 3600, ctx.id);
    const brand = inv.order.brandKey === 'skywood' ? 'Skywood' : 'Mr UK';
    const link = invoiceLink(inv.order.number, env.APP_URL);
    const text = `${brand}: your tax invoice ${inv.number} for order ${inv.order.number}, ${inv.amount.toLocaleString('en-US')} TZS (${inv.status === 'paid' ? 'paid' : 'to pay'}). Download: ${link}`;
    if (ch === 'sms') await integrations.sms.send(inv.order.contactPhone, text);
    else if (ch === 'whatsapp') await integrations.whatsapp.send(inv.order.contactPhone, text);
    else {
      if (!inv.order.contactEmail) throw new Error('This customer has no email address. Send it by SMS or WhatsApp.');
      await integrations.email.send(inv.order.contactEmail, `${brand} tax invoice ${inv.number}`, `Hello ${inv.order.contactName},\n\n${text}\n`);
    }
    await audit(ctx.email, 'invoice.send', 'Invoice', no, { channel: ch });
    // Timeline entry at the order's current status (no PII: invoice number and channel only).
    const ord = await prisma.order.findUnique({ where: { number: inv.order.number }, select: { id: true, status: true } });
    if (ord) await prisma.orderEvent.create({ data: { orderId: ord.id, status: ord.status, note: `Invoice ${inv.number} sent by ${ch === 'sms' ? 'SMS' : ch === 'whatsapp' ? 'WhatsApp' : 'email'} · ${ctx.name}`, actor: ctx.name } });
    revalidateAdmin();
    return { message: `Invoice link sent by ${ch === 'sms' ? 'SMS' : ch === 'whatsapp' ? 'WhatsApp' : 'email'}` };
  });
}

// Products -------------------------------------------------------------------------------

async function loadProduct(ctx: StaffContext, id: string) {
  const p = await prisma.product.findUnique({ where: { id: idZ.parse(id) } });
  if (!p) throw new Error('Product not found');
  assertBrand(ctx, p.brandKey);
  return p;
}

export async function updateProductFieldAction(id: string, field: 'price' | 'stock', value: string): Promise<ActionResult<Msg>> {
  return run('products.write', async (ctx) => {
    const p = await loadProduct(ctx, id);
    const f = z.enum(['price', 'stock']).parse(field);
    const v = f === 'price' ? intZ(1_000, 500_000_000).parse(String(value).replace(/[,\s]/g, '')) : intZ(0, 100_000).parse(value);
    await prisma.product.update({ where: { id: p.id }, data: { [f]: v } });
    await audit(ctx.email, `product.${f}`, 'Product', p.id, { from: p[f], to: v });
    if (f === 'stock') await checkStock([p.id]);
    revalidateStore();
    return { message: 'Saved' };
  });
}

/** A product can only be shown in the store once it has a price (drafts are created with price 0). */
const NEEDS_PRICE = 'Set a price before publishing';

export async function toggleProductHiddenAction(id: string): Promise<ActionResult<Msg>> {
  return run('products.write', async (ctx) => {
    const p = await loadProduct(ctx, id);
    if (p.hidden && p.price <= 0) throw new Error(NEEDS_PRICE);
    await prisma.product.update({ where: { id: p.id }, data: { hidden: !p.hidden } });
    await audit(ctx.email, p.hidden ? 'product.show' : 'product.hide', 'Product', p.id);
    await checkStock([p.id]);
    await checkPhotos(p.brandKey);
    revalidateStore();
    return { message: p.hidden ? 'Product is live' : 'Product hidden' };
  });
}

/** Drafts › Publish: one click once the price is set (hidden → live). */
export async function publishProductAction(id: string): Promise<ActionResult<Msg>> {
  return run('products.write', async (ctx) => {
    const p = await loadProduct(ctx, id);
    if (!p.hidden) return { message: 'Already live' };
    if (p.price <= 0) throw new Error(NEEDS_PRICE);
    // Guarded update: refuses if the price was cleared or someone published it in the meantime.
    const r = await prisma.product.updateMany({ where: { id: p.id, hidden: true, price: { gt: 0 } }, data: { hidden: false } });
    if (!r.count) throw new Error(NEEDS_PRICE);
    await audit(ctx.email, 'product.publish', 'Product', p.id, { price: p.price, stock: p.stock });
    await checkStock([p.id]);
    await checkPhotos(p.brandKey);
    revalidateStore();
    return { message: `${p.name} is live` };
  });
}

export async function uploadProductPhotoAction(id: string, fd: FormData): Promise<ActionResult<Msg & { url?: string }>> {
  return run('products.write', async (ctx) => {
    const p = await loadProduct(ctx, id);
    const url = await storePublicImage(fd.get('photo'), `products/${p.id}`);
    await prisma.product.update({ where: { id: p.id }, data: { images: [url, ...p.images.filter((x) => x !== url)].slice(0, 8) } });
    await audit(ctx.email, 'product.photo', 'Product', p.id, { url });
    await checkPhotos(p.brandKey);
    revalidateStore();
    return { message: 'Photo uploaded', url };
  });
}

export async function restockAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('inventory', async (ctx) => {
    const p = await loadProduct(ctx, id);
    // Positive adds a delivery; negative removes units (damaged, miscount). Available stock never goes below 0.
    const qty = intZ(-10_000, 10_000).refine((n) => n !== 0, 'Enter the units to add, or a minus number to remove').parse(String(fields(fd).qty ?? '').replace(/[\s,]/g, '').replace(/^[\u2212\u2013]/, '-'));
    if (qty < 0 && p.stock + qty < 0) throw new Error(p.stock ? `Only ${p.stock} available to remove` : 'Nothing available to remove');
    const u = await prisma.product.update({ where: { id: p.id }, data: { stock: { increment: qty } } });
    await audit(ctx.email, qty > 0 ? 'product.restock' : 'product.stock_remove', 'Product', p.id, { add: qty, stock: u.stock });
    await checkStock([p.id]);
    revalidateStore();
    return { message: `${qty > 0 ? '+' : '−'}${Math.abs(qty)} · now ${u.stock}` };
  });
}

export async function updateCategoryAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('products.write', async (ctx) => {
    const c = await prisma.category.findUnique({ where: { id: idZ.parse(id) } });
    if (!c) throw new Error('Category not found');
    assertBrand(ctx, c.brandKey);
    const f = z
      .object({
        name: textZ(60, 2),
        short: textZ(30, 2),
        subs: textZ(600, 2),
        // Hero film: same rule as the product video (Admin › Products). Empty = default film or the image hero.
        video: z
          .string()
          .trim()
          .max(300)
          .refine((v) => v === '' || /^(\/video\/[\w.-]+|https:\/\/[^\s"'<>]+)\.(mp4|webm)(\?[^\s"'<>]*)?$/i.test(v), 'Video: an .mp4 or .webm link (https://…) or a /video/… file')
          .default(''),
        videoPoster: z
          .string()
          .trim()
          .max(300)
          .refine((v) => v === '' || /^(\/(video|img)\/[\w./-]+|https:\/\/[^\s"'<>]+)\.(webp|jpe?g|png|avif)(\?[^\s"'<>]*)?$/i.test(v), 'Poster: a .webp/.jpg/.png link (https://…) or a /video/… or /img/… file')
          .default(''),
      })
      .parse(fields(fd));
    const subs = [...new Set(f.subs.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 20).map((s) => s.slice(0, 60));
    if (!subs.length) throw new Error('Add at least one sub-category');
    const used = await prisma.product.findMany({ where: { categoryId: c.id, sub: { notIn: subs } }, select: { sub: true }, distinct: ['sub'] });
    if (used.length) throw new Error(`Sub-category in use by products: ${used.map((u) => u.sub).join(', ')}`);
    await prisma.category.update({ where: { id: c.id }, data: { name: f.name, short: f.short, subs, video: f.video, videoPoster: f.videoPoster } });
    await audit(ctx.email, 'category.update', 'Category', c.id, { name: f.name, short: f.short, subs, video: f.video, videoPoster: f.videoPoster });
    revalidateStore();
    return { message: 'Category saved' };
  });
}

// Website CMS ----------------------------------------------------------------------------

async function setCms(ctx: StaffContext, brand: string, key: string, json: Prisma.InputJsonValue) {
  assertBrand(ctx, brand);
  await prisma.cmsBlock.upsert({ where: { brandKey_key: { brandKey: brand, key } }, create: { brandKey: brand, key, json, updatedBy: ctx.email }, update: { json, updatedBy: ctx.email } });
  await audit(ctx.email, 'cms.update', 'CmsBlock', `${brand}:${key}`, { section: key });
  revalidateStore();
}

async function getCmsJson<T>(brand: string, key: string, fallback: T): Promise<T> {
  const b = await prisma.cmsBlock.findUnique({ where: { brandKey_key: { brandKey: brand, key } } });
  return (b?.json as T) ?? fallback;
}

async function brandProductIds(brand: string): Promise<Set<string>> {
  return new Set((await prisma.product.findMany({ where: { brandKey: brand }, select: { id: true } })).map((p) => p.id));
}

export async function saveAnnouncementAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    await setCms(ctx, b, 'announcement', textZ(160).parse(fields(fd).announcement ?? ''));
    return { message: 'Announcement published' };
  });
}

export async function saveHeroAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    assertBrand(ctx, b);
    const f = fields(fd);
    const ids = await brandProductIds(b);
    const current = await getCmsJson<{ img?: string; imgMobile?: string; video?: string; videoPoster?: string; audio?: string }[]>(b, 'hero', []);
    const hrefZ = z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === '' || /^\/[A-Za-z0-9/_?=&.%-]*$/.test(v) || /^https:\/\/[^\s]+$/.test(v), 'Button link must start with / or https://');
    const priceZ = z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : Number(v.replace(/[,\s]/g, ''))))
      .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 1_000_000_000), 'Price must be a whole number of shillings');
    const slides = [];
    // Up to 5 slides; a slide with an empty headline is switched off (slide 1 is required).
    for (let i = 0; i < 5; i++) {
      const title = (f[`title_${i}`] ?? '').trim();
      if (i > 0 && !title) continue;
      const n = `Slide ${i + 1}: `;
      const s = z
        .object({
          pid: z.string().refine((v) => ids.has(v), `${n}choose a product`),
          eyebrow: textZ(40),
          title: textZ(80, 2),
          sub: textZ(160),
          cta: textZ(40),
          href: hrefZ,
          price: priceZ,
          layout: z.enum(['product', 'photo']).default('product'),
          theme: z.enum(['dark', 'light']).default('dark'),
          align: z.enum(['left', 'center', 'right']).default('left'),
          focal: z.string().trim().regex(/^\d{1,3}% \d{1,3}%$/, `${n}photo focus looks like "50% 40%"`).default('50% 50%'),
        })
        .parse({
          pid: f[`pid_${i}`],
          eyebrow: f[`eyebrow_${i}`] ?? '',
          title,
          sub: f[`sub_${i}`] ?? '',
          cta: f[`cta_${i}`] ?? '',
          href: f[`href_${i}`] ?? '',
          price: f[`price_${i}`] ?? '',
          layout: f[`layout_${i}`] || undefined,
          theme: f[`theme_${i}`] || undefined,
          align: f[`align_${i}`] || undefined,
          focal: f[`focal_${i}`] || undefined,
        });
      let img = checkbox(f[`clear_${i}`]) ? '' : (current[i]?.img ?? '');
      const file = fd.get(`img_${i}`);
      if (file instanceof File && file.size > 0) img = await storePublicImage(file, `cms/${b}-hero-${i + 1}`);
      let imgMobile = checkbox(f[`clearm_${i}`]) ? '' : (current[i]?.imgMobile ?? '');
      const mfile = fd.get(`imgm_${i}`);
      if (mfile instanceof File && mfile.size > 0) imgMobile = await storePublicImage(mfile, `cms/${b}-hero-${i + 1}-mobile`);
      let video = checkbox(f[`clearv_${i}`]) ? '' : (current[i]?.video ?? '');
      const vfile = fd.get(`video_${i}`);
      if (vfile instanceof File && vfile.size > 0) video = await storePublicMedia(vfile, `cms/${b}-hero-${i + 1}-video`, 'video');
      let videoPoster = checkbox(f[`clearp_${i}`]) || !video ? '' : (current[i]?.videoPoster ?? '');
      const pfile = fd.get(`poster_${i}`);
      if (video && pfile instanceof File && pfile.size > 0) videoPoster = await storePublicImage(pfile, `cms/${b}-hero-${i + 1}-poster`);
      let audio = checkbox(f[`cleara_${i}`]) ? '' : (current[i]?.audio ?? '');
      const afile = fd.get(`audio_${i}`);
      if (afile instanceof File && afile.size > 0) audio = await storePublicMedia(afile, `cms/${b}-hero-${i + 1}-music`, 'audio');
      slides.push({ ...s, img, imgMobile, video, videoPoster, audio });
    }
    await setCms(ctx, b, 'hero', slides);
    return { message: `Hero slides published (${slides.length} live)` };
  });
}

export async function saveOfferAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    const f = fields(fd);
    const v = z.object({ eyebrow: textZ(40), title: textZ(90, 2), sub: textZ(200), cta: textZ(30, 2), href: z.string().trim().regex(/^\/(?!\/)[\w\-/?=&.]*$/, 'Link: a page on this site, e.g. /deals') }).parse(f);
    const href = v.href.startsWith(`/${b}`) ? v.href : `/${b}${v.href === '/' ? '' : v.href}`;
    const current = await getCmsJson<{ img?: string }>(b, 'offer', {});
    let img = checkbox(f.clear_img) ? '' : (current?.img ?? '');
    const file = fd.get('offer_img');
    if (file instanceof File && file.size > 0) img = await storePublicImage(file, `cms/${b}-offer`);
    await setCms(ctx, b, 'offer', { on: checkbox(f.on), ...v, href, img });
    return { message: checkbox(f.on) ? 'Seasonal offer published' : 'Seasonal offer switched off' };
  });
}

export async function saveMegaPromoAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    const cats = (await prisma.category.findMany({ where: { brandKey: b }, select: { slug: true } })).map((c) => c.slug);
    const v = z.object({ eyebrow: textZ(30), title: textZ(80, 2), cta: textZ(30, 2), cat: z.string().refine((c) => cats.includes(c), 'Choose a category') }).parse(fields(fd));
    await setCms(ctx, b, 'megaPromo', v);
    return { message: 'Mega menu promo published' };
  });
}

export async function saveDealsAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    const f = fields(fd);
    const ids = await brandProductIds(b);
    const n = intZ(0, 12).parse(f.count ?? '0');
    const deals: { title: string; save: number; tag: string; items: string[] }[] = [];
    for (let i = 0; i < n; i++) {
      if (checkbox(f[`remove_${i}`])) continue;
      const title = textZ(60).parse(f[`title_${i}`] ?? '');
      const items = fd.getAll(`items_${i}`).filter((x): x is string => typeof x === 'string' && ids.has(x));
      if (!title && !items.length) continue; // blank "new bundle" row
      if (!title) throw new Error(`Bundle ${i + 1}: enter a name`);
      if (items.length < 2) throw new Error(`${title}: choose at least 2 products`);
      if (items.length > 6) throw new Error(`${title}: at most 6 products`);
      deals.push({ title, save: intZ(0, 60).parse(f[`save_${i}`] ?? '0'), tag: textZ(20).parse(f[`tag_${i}`] || 'Bundle'), items });
    }
    await setCms(ctx, b, 'deals', deals);
    return { message: `${deals.length} bundle${deals.length === 1 ? '' : 's'} published` };
  });
}

export async function saveSocialAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    assertBrand(ctx, b);
    const f = fields(fd);
    const url = z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === '' || /^https:\/\/[^\s]+$/.test(v), 'Links must start with https://');
    const social = z.object({ facebook: url, instagram: url, tiktok: url, youtube: url, x: url, linkedin: url }).parse({
      facebook: f.facebook ?? '',
      instagram: f.instagram ?? '',
      tiktok: f.tiktok ?? '',
      youtube: f.youtube ?? '',
      x: f.x ?? '',
      linkedin: f.linkedin ?? '',
    });
    await setCms(ctx, b, 'social', social);
    return { message: 'Social links published' };
  });
}

export async function saveAboutAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    assertBrand(ctx, b);
    const f = fields(fd);
    const count = (k: string, max: number) => intZ(0, max).parse(f[k] ?? '0');
    const facts: { label: string; value: string }[] = [];
    for (let i = 0; i < count('fact_count', 9); i++) {
      const label = textZ(40).parse(f[`fact_label_${i}`] ?? '');
      const value = textZ(60).parse(f[`fact_value_${i}`] ?? '');
      if (!label && !value) continue; // blank row = removed
      if (!label || !value) throw new Error(`Key fact ${i + 1}: fill both the label and the value`);
      facts.push({ label, value });
    }
    const activities: { title: string; text: string }[] = [];
    for (let i = 0; i < count('act_count', 13); i++) {
      if (checkbox(f[`act_remove_${i}`])) continue;
      const title = textZ(80).parse(f[`act_title_${i}`] ?? '');
      const text = textZ(400).parse(f[`act_text_${i}`] ?? '');
      if (!title && !text) continue;
      if (!title) throw new Error(`Activity ${i + 1}: enter a title`);
      activities.push({ title, text });
    }
    const current = aboutView(await getCmsJson<unknown>(b, 'about', null)).awards;
    const awards: { title: string; org: string; year: string; recipient: string; img: string }[] = [];
    for (let i = 0; i < count('aw_count', 13); i++) {
      if (checkbox(f[`aw_remove_${i}`])) continue;
      const title = textZ(120).parse(f[`aw_title_${i}`] ?? '');
      const org = textZ(120).parse(f[`aw_org_${i}`] ?? '');
      const file = fd.get(`aw_file_${i}`);
      const hasFile = file instanceof File && file.size > 0;
      if (!title && !org && !hasFile) continue;
      if (!title) throw new Error(`Award ${i + 1}: enter the award name`);
      // The photo already published for this row is kept unless a new one is uploaded (never taken from the form).
      let img = current[i]?.img ?? '';
      if (hasFile) img = await storePublicImage(file, `cms/${b}-award-${i + 1}`);
      awards.push({ title, org, year: textZ(20).parse(f[`aw_year_${i}`] ?? ''), recipient: textZ(120).parse(f[`aw_recipient_${i}`] ?? ''), img });
    }
    const leaders: { name: string; role: string; bio: string; img: string }[] = [];
    const currentLeaders = aboutView(await getCmsJson<unknown>(b, 'about', null)).leaders;
    for (let i = 0; i < count('ld_count', 13); i++) {
      if (checkbox(f[`ld_remove_${i}`])) continue;
      const name = textZ(80).parse(f[`ld_name_${i}`] ?? '');
      const role = textZ(80).parse(f[`ld_role_${i}`] ?? '');
      const file = fd.get(`ld_file_${i}`);
      const hasFile = file instanceof File && file.size > 0;
      if (!name && !role && !hasFile) continue;
      if (!name) throw new Error(`Leader ${i + 1}: enter the name`);
      let img = currentLeaders[i]?.img ?? '';
      if (hasFile) img = await storePublicImage(file, `cms/${b}-leader-${i + 1}`);
      leaders.push({ name, role, bio: textZ(500).parse(f[`ld_bio_${i}`] ?? ''), img });
    }
    const values: { title: string; text: string }[] = [];
    for (let i = 0; i < count('val_count', 7); i++) {
      if (checkbox(f[`val_remove_${i}`])) continue;
      const title = textZ(80).parse(f[`val_title_${i}`] ?? '');
      const text = textZ(300).parse(f[`val_text_${i}`] ?? '');
      if (!title && !text) continue;
      if (!title) throw new Error(`Value ${i + 1}: enter a title`);
      values.push({ title, text });
    }
    const about = {
      headline: textZ(120).parse(f.headline ?? ''),
      intro: textZ(400).parse(f.intro ?? ''),
      story: z.string().trim().max(4000, 'Keep the story under 4,000 characters').parse(f.story ?? ''),
      facts,
      activities,
      awards,
      leaders,
      eyebrow: textZ(80).parse(f.eyebrow ?? ''),
      mission: textZ(400).parse(f.mission ?? ''),
      vision: textZ(400).parse(f.vision ?? ''),
      values,
      visit: textZ(600).parse(f.visit ?? ''),
      closing: textZ(160).parse(f.closing ?? ''),
    };
    await setCms(ctx, b, 'about', about);
    return { message: 'About page published' };
  });
}

export async function saveSeoAction(brand: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('cms.write', async (ctx) => {
    const b = brandZ.parse(brand);
    assertBrand(ctx, b);
    const f = fields(fd);
    const v = z.object({ title: textZ(70, 5), desc: textZ(170, 10) }).parse({ title: f.title ?? '', desc: f.desc ?? '' });
    const cur = await getCmsJson<{ img?: string }>(b, 'seo', {});
    let img = checkbox(f.clearImg) ? '' : (cur.img ?? '');
    const file = fd.get('img');
    if (file instanceof File && file.size > 0) img = await storePublicImage(file, `cms/${b}-og`);
    await setCms(ctx, b, 'seo', { ...v, img });
    return { message: 'SEO and sharing card published' };
  });
}

// Promotions -----------------------------------------------------------------------------

export async function toggleHotAction(brand: string, productId: string): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const b = brandZ.parse(brand);
    assertBrand(ctx, b);
    const p = await loadProduct(ctx, productId);
    if (p.brandKey !== b) throw new Error('Product belongs to another brand');
    const cur = await getCmsJson<string[]>(b, 'hot', []);
    const on = cur.includes(p.id);
    const next = on ? cur.filter((x) => x !== p.id) : [...cur, p.id].slice(-24);
    await setCms(ctx, b, 'hot', next);
    return { message: on ? 'Removed from hot picks' : 'Added to hot picks' };
  });
}

export async function createFlashAction(fd: FormData): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const f = z.object({ productId: idZ, percent: intZ(1, 90) }).parse(fields(fd));
    const p = await loadProduct(ctx, f.productId);
    const pr = await prisma.promotion.create({ data: { brandKey: p.brandKey, kind: 'flash', productId: p.id, percent: f.percent, title: 'Flash deal', active: true } });
    await audit(ctx.email, 'promo.flash_create', 'Promotion', pr.id, { productId: p.id, percent: f.percent });
    revalidateStore();
    return { message: 'Flash deal live' };
  });
}

async function loadPromo(ctx: StaffContext, id: string) {
  const pr = await prisma.promotion.findUnique({ where: { id: idZ.parse(id) } });
  if (!pr) throw new Error('Promotion not found');
  assertBrand(ctx, pr.brandKey);
  return pr;
}

export async function toggleFlashAction(id: string): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const pr = await loadPromo(ctx, id);
    await prisma.promotion.update({ where: { id: pr.id }, data: { active: !pr.active } });
    await audit(ctx.email, pr.active ? 'promo.pause' : 'promo.activate', 'Promotion', pr.id);
    revalidateStore();
    return { message: pr.active ? 'Paused' : 'Active' };
  });
}

export async function deleteFlashAction(id: string): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const pr = await loadPromo(ctx, id);
    await prisma.promotion.delete({ where: { id: pr.id } });
    await audit(ctx.email, 'promo.delete', 'Promotion', pr.id);
    revalidateStore();
    return { message: 'Deleted' };
  });
}

function assertCodeScope(ctx: StaffContext, brandKey: string | null) {
  if (brandKey) assertBrand(ctx, brandKey);
  else if (!(ctx.canBrand('mruk') && ctx.canBrand('skywood'))) throw new AuthError('Codes for both brands need access to both brands');
}

export async function saveDiscountAction(fd: FormData): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const f = z
      .object({
        id: z.string().regex(/^[a-z0-9]{0,40}$/).optional(),
        code: z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z0-9]{3,20}$/, 'Codes are 3–20 letters or digits')),
        percent: z.coerce.number({ invalid_type_error: 'Enter a number' }).int('Whole numbers only').min(1, 'Discount must be at least 1%').max(90, 'Discount can be at most 90%'),
        brand: z.enum(['both', 'mruk', 'skywood'], { errorMap: () => ({ message: 'Choose a brand or both' }) }),
        minSubtotal: z.string().optional(),
        maxUses: z.string().optional(),
        expiresAt: z.string().optional(),
        active: z.string().optional(),
      })
      .parse(fields(fd));
    const brandKey = f.brand === 'both' ? null : f.brand;
    assertCodeScope(ctx, brandKey);
    const minSubtotal = f.minSubtotal?.trim() ? intZ(0, 500_000_000).parse(f.minSubtotal.replace(/[,\s]/g, '')) : null;
    const maxUses = f.maxUses?.trim() ? intZ(1, 1_000_000).parse(f.maxUses.replace(/[,\s]/g, '')) : null;
    let expiresAt: Date | null = null;
    if (f.expiresAt) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.expiresAt) || Number.isNaN(Date.parse(`${f.expiresAt}T00:00:00Z`))) throw new Error('Choose a valid end date');
      expiresAt = new Date(`${f.expiresAt}T20:59:59Z`); // 23:59 EAT
    }
    const data = { code: f.code, percent: f.percent, brandKey, minSubtotal, maxUses, expiresAt, active: checkbox(f.active) };
    if (f.id) {
      const cur = await prisma.discountCode.findUnique({ where: { id: f.id } });
      if (!cur) throw new Error('Code not found');
      assertCodeScope(ctx, cur.brandKey);
      if (maxUses !== null && maxUses < cur.uses) throw new Error(`This code has already been used ${cur.uses} times: the limit cannot be lower`);
      if (expiresAt && expiresAt < new Date() && cur.expiresAt?.getTime() !== expiresAt.getTime()) throw new Error('The end date is in the past');
      await prisma.discountCode.update({ where: { id: cur.id }, data });
      await audit(ctx.email, 'discount.update', 'DiscountCode', cur.id, { ...data, expiresAt: expiresAt?.toISOString() ?? null });
    } else {
      if (expiresAt && expiresAt < new Date()) throw new Error('The end date is in the past');
      const c = await prisma.discountCode.create({ data });
      await audit(ctx.email, 'discount.create', 'DiscountCode', c.id, { ...data, expiresAt: expiresAt?.toISOString() ?? null });
    }
    revalidateStore();
    return { message: `Code ${f.code} saved` };
  });
}

async function loadCode(ctx: StaffContext, id: string) {
  const c = await prisma.discountCode.findUnique({ where: { id: idZ.parse(id) } });
  if (!c) throw new Error('Code not found');
  assertCodeScope(ctx, c.brandKey);
  return c;
}

export async function toggleDiscountAction(id: string): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const c = await loadCode(ctx, id);
    await prisma.discountCode.update({ where: { id: c.id }, data: { active: !c.active } });
    await audit(ctx.email, c.active ? 'discount.pause' : 'discount.activate', 'DiscountCode', c.id, { code: c.code });
    revalidateStore();
    return { message: c.active ? 'Paused' : 'Active' };
  });
}

export async function deleteDiscountAction(id: string): Promise<ActionResult<Msg>> {
  return run('promos.write', async (ctx) => {
    const c = await loadCode(ctx, id);
    await prisma.discountCode.delete({ where: { id: c.id } });
    await audit(ctx.email, 'discount.delete', 'DiscountCode', c.id, { code: c.code });
    revalidateStore();
    return { message: 'Deleted' };
  });
}

// Support tickets ------------------------------------------------------------------------

async function loadTicket(ctx: StaffContext, id: string) {
  const t = await prisma.ticket.findUnique({ where: { id: idZ.parse(id) } });
  if (!t) throw new Error('Ticket not found');
  assertBrand(ctx, t.brandKey);
  const scope = ticketIssueScope(ctx);
  if (scope && !scope.includes(t.issue)) throw new AuthError('This ticket is handled by another team');
  return t;
}

export async function replyTicketAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('tickets.write', async (ctx) => {
    const t = await loadTicket(ctx, id);
    const f = fields(fd);
    const body = textZ(1000, 2).parse(f.body ?? '');
    const internal = checkbox(f.internal);
    await prisma.ticketMessage.create({ data: { ticketId: t.id, author: ctx.name, internal, body } });
    const status = internal ? (t.status === 'new' ? 'open' : t.status) : t.status === 'resolved' ? 'resolved' : 'waiting';
    await prisma.ticket.update({ where: { id: t.id }, data: { status, assignee: t.assignee || ctx.name } });
    if (!internal) {
      const brand = t.brandKey === 'skywood' ? 'Skywood' : 'Mr UK';
      await integrations.sms.send(t.phone, `${brand} support (${t.number}): ${body.slice(0, 400)}`).catch(() => undefined);
    }
    await audit(ctx.email, internal ? 'ticket.note' : 'ticket.reply', 'Ticket', t.number, { internal, status });
    if (status !== t.status) await emitTaskEvent({ type: 'ticket.status', brand: t.brandKey, ticketId: t.id, number: t.number, status }, ctx.name);
    revalidateAdmin();
    return { message: internal ? 'Internal note added' : 'Reply sent to the customer by SMS' };
  });
}

export async function assignTicketAction(id: string): Promise<ActionResult<Msg>> {
  return run('tickets.write', async (ctx) => {
    const t = await loadTicket(ctx, id);
    await prisma.ticket.update({ where: { id: t.id }, data: { assignee: ctx.name, status: t.status === 'new' ? 'open' : t.status } });
    await audit(ctx.email, 'ticket.assign', 'Ticket', t.number, { assignee: ctx.id });
    await assignEntityTasks('Ticket', t.id, ctx.id, ['ticket.respond']);
    revalidateAdmin();
    return { message: 'Assigned to you' };
  });
}

export async function ticketStatusAction(id: string, status: string): Promise<ActionResult<Msg>> {
  return run('tickets.write', async (ctx) => {
    const t = await loadTicket(ctx, id);
    const st = z.enum(['new', 'open', 'waiting', 'resolved']).parse(status);
    await prisma.ticket.update({ where: { id: t.id }, data: { status: st } });
    await audit(ctx.email, 'ticket.status', 'Ticket', t.number, { from: t.status, to: st });
    await emitTaskEvent({ type: 'ticket.status', brand: t.brandKey, ticketId: t.id, number: t.number, status: st }, ctx.name);
    revalidateAdmin();
    return { message: `Ticket ${st}` };
  });
}

// Settings and users (owner only) -----------------------------------------------------------

/** Random temporary password that passes the strength rules (upper, lower, digits, symbol). */
function tempPassword(): string {
  return `Tmp-${randomBytes(6).toString('base64url')}-${randomBytes(3).toString('hex')}9`;
}

/** Keep at least one active Admin so nobody is locked out of Settings. */
async function assertOwnerRemains(userId: string, nextRole: string, nextActive: boolean) {
  if (nextRole === 'owner' && nextActive) return;
  const others = await prisma.staffUser.count({ where: { roleId: 'owner', active: true, id: { not: userId } } });
  if (!others) throw new Error('Keep at least one active Admin');
}

function brandsFrom(fd: FormData): string[] {
  const picked = fd.getAll('brands').filter((x): x is string => x === 'mruk' || x === 'skywood');
  const uniq = [...new Set(picked)];
  return uniq.length === 2 ? ['*'] : uniq;
}

/** The roles ticked on a staff form ("roles" checkboxes): main role + the others, registry order. Only roles that exist. */
async function rolesFrom(fd: FormData): Promise<{ main: string; extra: string[] }> {
  const known = new Set((await prisma.role.findMany({ select: { id: true } })).map((r) => r.id));
  const ticked = fd.getAll('roles').filter((x): x is string => typeof x === 'string' && known.has(x));
  const picked = splitRoles(ticked);
  if (!picked) throw new Error('Tick at least one role');
  return picked;
}

export async function createStaffAction(fd: FormData): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const f = z.object({ name: textZ(80, 2), email: z.string().trim().toLowerCase().email('Enter a valid email').max(160) }).parse(fields(fd));
    const picked = await rolesFrom(fd);
    const brands = brandsFrom(fd);
    if (!brands.length) throw new Error('Choose at least one brand');
    const temp = tempPassword();
    const u = await prisma.staffUser.create({ data: { name: f.name, email: f.email, roleId: picked.main, extraRoles: picked.extra, brands, passwordHash: hashPassword(temp), mustChangePassword: true } });
    await audit(ctx.email, 'staff.create', 'StaffUser', u.id, { roles: [picked.main, ...picked.extra], brands });
    revalidateAdmin();
    return { message: `Created. Temporary password (shown once): ${temp} — they ${staff2faRequired() ? 'set up 2FA and ' : ''}choose their own password at first sign-in.` };
  });
}

export async function updateStaffAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const u = await prisma.staffUser.findUnique({ where: { id: idZ.parse(id) } });
    if (!u) throw new Error('User not found');
    const f = fields(fd);
    const picked = await rolesFrom(fd);
    const roleId = picked.main;
    const extraRoles = picked.extra;
    const brands = brandsFrom(fd);
    if (!brands.length) throw new Error('Choose at least one brand');
    const active = checkbox(f.active);
    const rolesChanged = roleId !== u.roleId || extraRoles.join() !== [...u.extraRoles].sort().join();
    if (u.id === ctx.id && (!active || rolesChanged)) throw new Error('You cannot change your own role or deactivate yourself');
    if (u.roleId === 'owner' && u.active) await assertOwnerRemains(u.id, roleId, active);
    await prisma.staffUser.update({ where: { id: u.id }, data: { roleId, extraRoles, brands, active } });
    if (!active || roleId !== u.roleId) await prisma.session.deleteMany({ where: { staffId: u.id } });
    await audit(ctx.email, 'staff.update', 'StaffUser', u.id, { roles: { from: [u.roleId, ...u.extraRoles], to: [roleId, ...extraRoles] }, brands, active });
    revalidateAdmin();
    return { message: 'Saved' };
  });
}

/**
 * Per-person permission changes on top of the role preset: the ticked "perm" boxes are stored as
 * additions and removals relative to the person's roles. Takes effect on their next request.
 */
export async function updateStaffPermissionsAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const u = await prisma.staffUser.findUnique({ where: { id: idZ.parse(id) }, include: { role: true } });
    if (!u) throw new Error('User not found');
    const ticked = z.array(z.string().max(40)).max(100).parse(fd.getAll('perm'));
    const extra = u.extraRoles.length ? await prisma.role.findMany({ where: { id: { in: u.extraRoles } }, select: { permissions: true } }) : [];
    const roles = { role: u.role.permissions, extra: extra.map((r) => r.permissions) };
    const current = effectivePermissions({ ...roles, grants: u.grantPermissions, revokes: u.revokePermissions });
    let next: { grants: string[]; revokes: string[] };
    try {
      next = permissionOverrides(rolePermissions(roles), ticked, { self: u.id === ctx.id, current });
    } catch (e) {
      throw new AuthError(e instanceof Error ? e.message : 'Not allowed');
    }
    const added = next.grants.filter((p) => !u.grantPermissions.includes(p));
    const removed = next.revokes.filter((p) => !u.revokePermissions.includes(p));
    const unAdded = u.grantPermissions.filter((p) => !next.grants.includes(p));
    const unRemoved = u.revokePermissions.filter((p) => !next.revokes.includes(p));
    if (!added.length && !removed.length && !unAdded.length && !unRemoved.length) return { message: 'No changes' };
    await prisma.staffUser.update({ where: { id: u.id }, data: { grantPermissions: next.grants, revokePermissions: next.revokes } });
    await audit(ctx.email, 'staff.permissions', 'StaffUser', u.id, { added, removed, addedUndone: unAdded, removedUndone: unRemoved, now: { added: next.grants, removed: next.revokes } });
    revalidateAdmin();
    return { message: 'Permissions saved' };
  });
}

export async function resetStaffTotpAction(id: string): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const u = await prisma.staffUser.findUnique({ where: { id: idZ.parse(id) } });
    if (!u) throw new Error('User not found');
    await prisma.staffUser.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecretEnc: null } });
    await prisma.session.deleteMany({ where: { staffId: u.id } });
    await audit(ctx.email, 'staff.reset_2fa', 'StaffUser', u.id);
    revalidateAdmin();
    if (u.id === ctx.id) redirect('/admin/login');
    return { message: '2FA reset. They will enrol again at next sign-in.' };
  });
}

export async function setTempPasswordAction(id: string): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const u = await prisma.staffUser.findUnique({ where: { id: idZ.parse(id) } });
    if (!u) throw new Error('User not found');
    if (u.id === ctx.id) throw new Error('Change your own password from My account');
    const temp = tempPassword();
    await prisma.staffUser.update({ where: { id: u.id }, data: { passwordHash: hashPassword(temp), mustChangePassword: true, passwordChangedAt: null, failedLogins: 0, lockedUntil: null } });
    await prisma.session.deleteMany({ where: { staffId: u.id } });
    await audit(ctx.email, 'staff.password_reset', 'StaffUser', u.id, { mustChange: true, sessionsRevoked: true });
    revalidateAdmin();
    return { message: `Temporary password (shown once): ${temp} — they must choose a new one at next sign-in.` };
  });
}

// My account ---------------------------------------------------------------------------------

export async function changeOwnPasswordAction(fd: FormData): Promise<ActionResult<Msg>> {
  try {
    const ctx = await requireStaff(undefined, { allowPasswordChange: true });
    const f = z
      .object({ current: z.string().min(1, 'Enter your current password').max(200), next: z.string().min(1, 'Enter a new password').max(200), confirm: z.string().max(200) })
      .parse(fields(fd));
    if (f.next !== f.confirm) return { ok: false, error: 'The new passwords do not match', field: 'confirm' };
    await changeOwnStaffPassword(ctx, f.current, f.next);
    revalidateAdmin();
    return { ok: true, data: { message: 'Password changed. Other devices have been signed out.' } };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Settings › Pay Later by Azania Bank: per-brand On/Off (owner, or a role with 'paylater.toggle').
 * Audit-logged and refreshes the storefront cache (server/paylater.ts).
 */
export async function setPayLaterAction(brand: string, enabled: boolean): Promise<ActionResult<Msg>> {
  try {
    const ctx = await requireStaff();
    if (!ctx.can('paylater.toggle') && !ctx.can('settings')) throw new AuthError(`Your role (${ctx.roleName}) cannot switch Pay Later`);
    const b = z.enum(['mruk', 'skywood']).parse(brand);
    assertBrand(ctx, b);
    const on = z.boolean().parse(enabled);
    await setPayLater(b, on, ctx.email);
    revalidateAdmin();
    revalidatePath('/', 'layout');
    return { ok: true, data: { message: `Pay Later by Azania Bank is now ${on ? 'on' : 'off'} for ${b === 'mruk' ? 'Mr UK' : 'Skywood'}` } };
  } catch (e) {
    return fail(e);
  }
}

const NOTIFY_KEYS = ['orders', 'bank', 'stock', 'tickets', 'marketing', 'daily'] as const;

export async function saveNotificationsAction(fd: FormData): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const f = fields(fd);
    const value = Object.fromEntries(NOTIFY_KEYS.map((k) => [k, checkbox(f[k])]));
    await prisma.setting.upsert({ where: { key: 'notifications' }, create: { key: 'notifications', value }, update: { value } });
    await audit(ctx.email, 'settings.notifications', 'Setting', 'notifications', value);
    revalidateAdmin();
    return { message: 'Notification settings saved' };
  });
}

export async function saveSecurityAction(fd: FormData): Promise<ActionResult<Msg>> {
  return run('settings', async (ctx) => {
    const f = fields(fd);
    const cur = ((await prisma.setting.findUnique({ where: { key: 'security' } }))?.value ?? {}) as Record<string, unknown>;
    // Two-factor sign-in is always enforced; drop the old no-op "require2fa" toggle value.
    const { require2fa: _old, ...rest } = cur;
    const value = { ...rest, sessionTimeoutMinutes: intZ(5, 480).parse(f.sessionTimeoutMinutes) };
    await prisma.setting.upsert({ where: { key: 'security' }, create: { key: 'security', value }, update: { value } });
    await audit(ctx.email, 'settings.security', 'Setting', 'security', value as Prisma.InputJsonValue);
    revalidateAdmin();
    return { message: 'Security settings saved' };
  });
}

// Ambassadors (Marketing) ---------------------------------------------------------------------

/** New ambassador: a personal discount code (customer discount) plus a commission on delivered orders. */
export async function createAmbassadorAction(fd: FormData): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const f = fields(fd);
    const name = textZ(80, 2).parse(f.name ?? '');
    const phone = normalizeTzPhone(f.phone ?? '');
    if (!phone) throw new Error('Enter a valid Tanzanian phone number (+255…)');
    const scope = z.enum(['both', 'mruk', 'skywood']).parse(f.brand || 'both');
    if (scope === 'both') {
      if (!(ctx.canBrand('mruk') && ctx.canBrand('skywood'))) throw new AuthError('An ambassador for both brands needs access to both brands');
    } else assertBrand(ctx, scope);
    const discount = intZ(0, 30).parse(f.discount || String(AMBASSADOR_DEFAULTS.discountPercent));
    const commission = intZ(0, 20).parse(f.commission || String(AMBASSADOR_DEFAULTS.commissionPercent));
    let code = f.code?.trim() ? normaliseCode(f.code) : null;
    if (f.code?.trim() && !code) throw new Error('A code is 4 to 20 letters and digits');
    for (let i = 0; !code && i < 20; i++) {
      const c = suggestAmbassadorCode(name, randomBytes(1)[0]!);
      if (!(await prisma.discountCode.findUnique({ where: { code: c } }))) code = c;
    }
    if (!code) throw new Error('Choose a code');
    if (await prisma.discountCode.findUnique({ where: { code } })) throw new Error(`The code ${code} is already in use`);
    const brandKey = scope === 'both' ? null : scope;
    const a = await prisma.$transaction(async (tx) => {
      await tx.discountCode.create({ data: { code: code!, percent: discount, brandKey, active: true } });
      return tx.ambassador.create({ data: { name, phone, brandKey, code: code!, commissionPercent: commission } });
    });
    await audit(ctx.email, 'ambassador.create', 'Ambassador', a.id, { code, discount, commission, brand: scope });
    revalidateAdmin();
    return { message: `Ambassador ${name} added with code ${code}` };
  });
}

/** Pause or resume an ambassador: their code stops (or starts) working at checkout. */
export async function toggleAmbassadorAction(id: string): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const a = await prisma.ambassador.findUnique({ where: { id: idZ.parse(id) } });
    if (!a) throw new Error('Ambassador not found');
    if (a.brandKey) assertBrand(ctx, a.brandKey);
    await prisma.$transaction([prisma.ambassador.update({ where: { id: a.id }, data: { active: !a.active } }), prisma.discountCode.updateMany({ where: { code: a.code }, data: { active: !a.active } })]);
    await audit(ctx.email, a.active ? 'ambassador.pause' : 'ambassador.resume', 'Ambassador', a.id, { code: a.code });
    revalidateAdmin();
    return { message: `${a.name} ${a.active ? 'paused' : 'active again'}` };
  });
}

/** Record a commission payout (never more than what is owed for delivered orders). */
export async function ambassadorPayoutAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('marketing.write', async (ctx) => {
    const a = await prisma.ambassador.findUnique({ where: { id: idZ.parse(id) }, include: { payouts: true } });
    if (!a) throw new Error('Ambassador not found');
    if (a.brandKey) assertBrand(ctx, a.brandKey);
    const f = fields(fd);
    const amount = intZ(1, 100_000_000).parse(f.amount ?? '');
    const orders = await prisma.order.findMany({ where: { discountCode: a.code }, select: { status: true, subtotal: true, discount: true } });
    const t = ambassadorTotals(orders, a.commissionPercent, a.payouts.reduce((s, p) => s + p.amount, 0));
    if (amount > t.owed) throw new Error(`Only ${t.owed.toLocaleString('en-US')} TZS is owed for delivered orders`);
    await prisma.ambassadorPayout.create({ data: { ambassadorId: a.id, amount, note: textZ(120).parse(f.note ?? ''), paidBy: ctx.name } });
    await audit(ctx.email, 'ambassador.payout', 'Ambassador', a.id, { amount });
    revalidateAdmin();
    return { message: `Payout of ${amount.toLocaleString('en-US')} TZS recorded for ${a.name}` };
  });
}

// Azania settlements (Pay Later, Partner Advance API) --------------------------------------

const scopeOf = (ctx: StaffContext) => ['mruk', 'skywood'].filter((b) => ctx.canBrand(b));
const refZ = z.string().trim().min(3, 'Enter the bank transfer reference').max(80);
const dayZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date');

/** Finance: UNKNOWN loan confirmed with Azania Bank as booked (enter its references) or not booked. */
export async function resolveLoanAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const f = fields(fd);
    const outcome = z.enum(['COMPLETED', 'FAILED']).parse(f.outcome);
    const optInt = (v?: string) => (v && v.trim() ? intZ(0, 1_000_000_000).parse(v.replace(/[,\s]/g, '')) : null);
    const data =
      outcome === 'COMPLETED'
        ? { loanId: textZ(60, 2).parse(f.loanId ?? ''), cbsReference: textZ(60, 2).parse(f.cbsReference ?? ''), loanInterest: optInt(f.loanInterest), outstandingAmount: optInt(f.outstandingAmount) }
        : { reason: textZ(200, 3).parse(f.reason ?? '') };
    const l = await resolveUnknownLoan(idZ.parse(id), scopeOf(ctx), outcome, data, ctx.name);
    await audit(ctx.email, `loan.resolve_${outcome.toLowerCase()}`, 'AdvanceLoan', l.id, { order: l.order.number, from: l.status, to: outcome });
    revalidateAdmin();
    revalidateStore();
    return { message: outcome === 'COMPLETED' ? `Loan for ${l.order.number} recorded as completed` : `Loan for ${l.order.number} recorded as not booked; order rejected` };
  });
}

/** Finance: Azania's transfer for a whole batch day arrived (loans minus reversals). */
export async function settleBatchAction(batchDate: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const day = dayZ.parse(batchDate);
    const f = fields(fd);
    const ref = refZ.parse(f.ref ?? '');
    const settledAt = new Date(`${dayZ.parse(f.date ?? '')}T12:00:00+03:00`);
    const open = await prisma.loanSettlement.findMany({ where: { batchDate: day, status: { in: ['AWAITING', 'OVERDUE'] }, loan: { brandKey: { in: scopeOf(ctx) } } }, select: { id: true } });
    const done = await setSettlementStatus(open.map((o) => o.id), scopeOf(ctx), 'SETTLED', { ref, settledAt }, ctx.name);
    await audit(ctx.email, 'settlement.batch_settled', 'LoanSettlement', day, { items: done.length, ref });
    revalidateAdmin();
    return { message: `${done.length} item(s) marked settled` };
  });
}

export async function settleItemAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const f = fields(fd);
    const ref = refZ.parse(f.ref ?? '');
    const [r] = await setSettlementStatus([idZ.parse(id)], scopeOf(ctx), 'SETTLED', { ref }, ctx.name);
    await audit(ctx.email, 'settlement.settled', 'LoanSettlement', r!.id, { kind: r!.kind, order: r!.loan.order.number, ref });
    revalidateAdmin();
    return { message: r!.kind === 'REVERSAL' ? 'Reversal recorded; loan reversed' : 'Marked settled' };
  });
}

export async function disputeItemAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const note = textZ(300, 3).parse(fields(fd).note ?? '');
    const [r] = await setSettlementStatus([idZ.parse(id)], scopeOf(ctx), 'DISPUTED', { note }, ctx.name);
    await audit(ctx.email, 'settlement.disputed', 'LoanSettlement', r!.id, { order: r!.loan.order.number });
    revalidateAdmin();
    return { message: 'Marked disputed' };
  });
}

/** Finance / Order desk: a delivered Pay Later order came back (standard returns): loan reversal due. */
export async function recordReturnAction(id: string, fd: FormData): Promise<ActionResult<Msg>> {
  return run('advance.write', async (ctx) => {
    const note = textZ(200).parse(fields(fd).note ?? '');
    const l = await recordPayLaterReturn(idZ.parse(id), scopeOf(ctx), note, ctx.name);
    await audit(ctx.email, 'loan.reversal_due', 'AdvanceLoan', l.id, { order: l.order.number, reason: 'return' });
    revalidateAdmin();
    return { message: `Reversal due for ${l.order.number}${l.cashRefund ? '; refund the cash part to the customer' : ''}` };
  });
}

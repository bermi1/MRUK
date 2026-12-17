import 'server-only';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { decrypt, encrypt, prisma, sha256, type Prisma } from '@bt/db';
import { isListable, LISTABLE_PRICED as LISTABLE } from './listable';
import {
  assertAdvanceTransition,
  assertOrderTransition,
  assessAffordability,
  azaniaMethod,
  buildSchedule,
  CONTRACT_CONSENTS,
  contractNumber,
  contractTerms,
  deliveryFee,
  firstDeductionDate,
  fmtDate,
  fmtTZS,
  initialOrderStatus,
  staffConfirmed,
  isAdvanceTerm,
  monthlyInstalment,
  normaliseNida,
  normalizeTzPhone,
  orderNumber,
  paymentAllowed,
  paymentLabel,
  PAY_LATER_OFF_MESSAGE,
  releasesStock,
  salePrice,
  signatureMatches,
  type AdvanceStatus,
  type OrderStatus,
  type PaymentMethod,
} from '@bt/core';
import { contractPdf, invoicePdf } from '@bt/integrations';
import type { BrandKey } from '@/lib/types';
import { getCart, clearCart, consumeCart, flashDiscounts } from './cart';
import { env } from './env';
import { refreshCatalog } from './catalog';
import { integrations } from './integrations';
import { awardOrderPoints, reverseOrderPoints } from './loyalty';
import { applyPayLaterCancel, assertPayLaterTransition } from './azania-cancel';
import { payLaterLive } from './paylater';
import { sign } from './session';
import { checkOrderStock, checkStock, emitTaskEvent } from './tasks';


export class CheckoutError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

/** Unpaid card / Azania account orders hold stock for 30 minutes. */
const RESERVATION_MINUTES = 30;

export async function nextNumber(tx: Prisma.TransactionClient, key: string, start: number): Promise<number> {
  const c = await tx.counter.upsert({ where: { key }, create: { key, value: start }, update: { value: { increment: 1 } } });
  return c.value;
}

export function confirmationToken(number: string): string {
  return sign(`order:${number}`);
}

export function confirmationPath(brand: BrandKey, number: string): string {
  return `/${brand}/order/${number}?t=${confirmationToken(number)}`;
}

async function brandLogo(brand: string): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await readFile(resolve(process.cwd(), `public/brand/${brand}.png`)));
  } catch {
    return undefined;
  }
}

async function azaniaLogo(): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await readFile(resolve(process.cwd(), 'public/brand/azania-bank.png')));
  } catch {
    return undefined;
  }
}

interface ContactInput {
  name: string;
  phone: string;
  email?: string;
  region: string;
  address?: string;
}

/** Reserve stock for the cart lines; throws if any line can't be filled. */
export async function reserveStock(tx: Prisma.TransactionClient, brand: BrandKey, lines: { productId: string; qty: number; name: string }[]) {
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 20) throw new CheckoutError('Please update your cart.');
    // Only this brand's live, priced products (never a hidden price-0 draft or the sister brand's stock).
    const r = await tx.product.updateMany({ where: { id: l.productId, brandKey: brand, stock: { gte: l.qty }, ...LISTABLE, price: { gt: 0 } }, data: { stock: { decrement: l.qty } } });
    if (r.count !== 1) throw new CheckoutError(`Sorry, ${l.name} no longer has enough stock. Please update your cart.`);
  }
  stockChanged();
}

/**
 * Count one use of a discount code for a placed order, atomically: two shoppers cannot both take the
 * last use of a code with a limit, and a code paused meanwhile is refused.
 */
export async function countCodeUse(tx: Prisma.TransactionClient, code: string) {
  const n = await tx.$executeRaw`UPDATE "DiscountCode" SET "uses" = "uses" + 1 WHERE "code" = ${code} AND "active" = true AND ("maxUses" IS NULL OR "uses" < "maxUses") AND ("expiresAt" IS NULL OR "expiresAt" > now())`;
  if (n !== 1) throw new CheckoutError(`Discount code ${code} is no longer available. Remove it from your cart and try again.`, 'discount');
}

/** Shown stock comes from the catalogue cache; refresh it when stock moves. */
function stockChanged() {
  try {
    refreshCatalog();
  } catch {
    // Not inside a server action or route (e.g. during render): the cache expires within a minute.
  }
}

export async function restock(tx: Prisma.TransactionClient, orderId: string) {
  const items = await tx.orderItem.findMany({ where: { orderId } });
  for (const i of items) await tx.product.update({ where: { id: i.productId }, data: { stock: { increment: i.qty } } });
  stockChanged();
}

export function validateContact(c: ContactInput) {
  const phone = normalizeTzPhone(c.phone);
  if (!c.name.trim()) throw new CheckoutError('Enter your full name', 'name');
  if (!phone) throw new CheckoutError('Enter a valid Tanzanian phone number (+255…)', 'phone');
  return { ...c, phone, name: c.name.trim().slice(0, 120) };
}

export interface PlaceOrderInput extends ContactInput {
  method: Exclude<PaymentMethod, 'salary_advance'>;
  consent: boolean;
  /** The total the customer saw on the button; the order is refused if the cart now prices differently. */
  expectedTotal?: number;
  channel: 'web' | 'app' | 'azania';
  customerId?: string | null;
}

const AZANIA_OFF_MESSAGE = 'Payment through Azania Bank is not available at the moment. Please pay by card or on delivery.';

/**
 * Server-side gate for a payment method (never trust the page the customer had open): Azania Bank
 * methods only while the brand's Azania switch is on, and the mock gateways only where they may take
 * payments (development or a DEMO_MODE site, see env.mockPayments).
 */
async function assertMethodOpen(brand: BrandKey, method: PaymentMethod) {
  if (azaniaMethod(method) && !(await payLaterLive(brand))) throw new CheckoutError(AZANIA_OFF_MESSAGE, 'method');
  const gatewayLive = method === 'azania_account' && env.AZANIA_ADAPTER === 'live';
  if ((method === 'card' || method === 'azania_account') && !gatewayLive && !env.mockPayments) {
    throw new CheckoutError('Online payment is not available yet. Please choose pay on delivery or contact us.', 'method');
  }
}

/** Pay in full: card, Azania account or pay on delivery. */
export async function placeOrder(brand: BrandKey, input: PlaceOrderInput) {
  await releaseExpiredReservations();
  const cart = await getCart(brand);
  if (!cart.lines.length) throw new CheckoutError('Your cart is empty');
  if (!input.consent) throw new CheckoutError('Please accept the privacy notice to continue', 'consent');
  // A code that expired, a price edit or a flash deal ending since the page loaded: never charge more than was shown.
  if (input.expectedTotal !== undefined && input.expectedTotal !== cart.total) {
    throw new CheckoutError(`Your total has changed to ${fmtTZS(cart.total)}${cart.discountError ? ` (${cart.discountError.toLowerCase()})` : ''}. Check the summary and place the order again.`, 'total');
  }
  const c = validateContact({ ...input, region: cart.region });
  if (!paymentAllowed(input.method, cart.region)) throw new CheckoutError('Pay on delivery is only available in Dar es Salaam', 'method');
  await assertMethodOpen(brand, input.method);
  const status: OrderStatus = initialOrderStatus(input.method, false);
  // Pay on delivery / before delivery: the Order desk calls first, so the reservation does not expire.
  const byPhone = staffConfirmed(input.method);

  const order = await prisma.$transaction(async (tx) => {
    // First take the cart: a second, concurrent submit of the same cart waits here and finds it empty.
    if ((await consumeCart(tx, brand)) === 0) throw new CheckoutError('This order has already been placed. Check your SMS or account for the order number.');
    await reserveStock(tx, brand, cart.lines);
    const seq = await nextNumber(tx, `order:${brand}`, brand === 'mruk' ? 10_500 : 20_400);
    const o = await tx.order.create({
      data: {
        number: orderNumber(brand, seq),
        brandKey: brand,
        customerId: input.customerId ?? null,
        contactName: c.name,
        contactPhone: c.phone,
        contactEmail: (input.email ?? '').slice(0, 160),
        region: cart.region,
        addressLine: (input.address ?? '').slice(0, 240),
        channel: input.channel,
        paymentMethod: input.method,
        status,
        subtotal: cart.subtotal,
        discount: cart.discount,
        discountCode: cart.discountCode && !cart.discountError ? cart.discountCode : null,
        deliveryFee: cart.delivery,
        total: cart.total,
        branch: cart.region,
        consentAt: new Date(),
        reservedUntil: status === 'placed' && !byPhone ? new Date(Date.now() + RESERVATION_MINUTES * 60_000) : null,
        items: { create: cart.lines.map((l) => ({ productId: l.productId, name: l.name, model: l.model, price: l.price, qty: l.qty })) },
        events: { create: [{ status: 'placed', note: 'Order placed', actor: 'customer' }, ...(status !== 'placed' ? [{ status, note: 'Pay on delivery confirmed', actor: 'system' }] : [])] },
        payments: { create: { method: input.method, amount: cart.total, status: 'pending' } },
      },
    });
    if (cart.discountCode && !cart.discountError) await countCodeUse(tx, cart.discountCode);
    return o;
  });
  await clearCart(brand);
  // Route the work (never blocks the order): confirmed orders go to the warehouse to pack.
  await emitTaskEvent({ type: 'order.placed', brand, number: order.number, status: order.status as OrderStatus, method: input.method });
  await checkStock(cart.lines.map((l) => l.productId));
  if (byPhone) await notifyCustomer(order.contactPhone, `${brandName(brand)}: we received order ${order.number} (${fmtTZS(order.total)}). Our team will call you shortly to confirm it. Track: ${order.number}`);
  return { number: order.number, next: byPhone ? ('confirmed' as const) : ('pay' as const) };
}

export interface AdvanceInput extends ContactInput {
  months: number;
  nida: string;
  employer: string;
  checkNumber: string;
  jobTitle: string;
  netSalary: number;
  account: string;
  signature: string;
  consents: [boolean, boolean];
  channel: 'web' | 'app' | 'azania';
  customerId?: string | null;
  signerIp?: string;
  /** Mini app: bank-held identity already verified by SSO + PIN. */
  bankVerified?: boolean;
}

/** Salary Advance purchase: application, schedule, signed contract PDF, submission to Azania Bank. */
export async function placeAdvanceOrder(brand: BrandKey, input: AdvanceInput, cartOverride?: { lines: { productId: string; qty: number }[]; region: string }) {
  // Admin switch (Settings › Pay Later): never trust the page the customer had open.
  if (!(await payLaterLive(brand))) throw new CheckoutError(PAY_LATER_OFF_MESSAGE, 'method');
  await releaseExpiredReservations();
  let lines: { productId: string; qty: number; name: string; model: string; price: number }[];
  let region: string;
  let subtotal: number;
  let delivery: number;
  let discount = 0;
  let discountCode: string | null = null;
  if (cartOverride) {
    const ps = await prisma.product.findMany({ where: { id: { in: cartOverride.lines.map((l) => l.productId) }, brandKey: brand, ...LISTABLE } });
    const off = await flashDiscounts(brand);
    lines = cartOverride.lines.map((l) => {
      const p = ps.find((x) => x.id === l.productId);
      if (!p) throw new CheckoutError('Product not found');
      // Same unit price as the cart and the storefront: a live flash deal applies here too.
      return { productId: p.id, qty: l.qty, name: p.name, model: p.model, price: salePrice(p.price, off(p.id)) };
    });
    region = cartOverride.region;
    subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
    delivery = deliveryFee(region, subtotal);
  } else {
    const cart = await getCart(brand);
    if (!cart.lines.length) throw new CheckoutError('Your cart is empty');
    lines = cart.lines;
    region = cart.region;
    subtotal = cart.subtotal;
    delivery = cart.delivery;
    discount = cart.discount;
    discountCode = cart.discountCode && !cart.discountError ? cart.discountCode : null;
  }
  const total = subtotal - discount + delivery;
  const c = validateContact({ ...input, region });
  if (!isAdvanceTerm(input.months)) throw new CheckoutError('Choose a 1, 2 or 3 month term', 'months');
  const nida = normaliseNida(input.nida);
  if (!nida) throw new CheckoutError('Enter your 20-digit NIDA number', 'nida');
  if (!input.employer.trim()) throw new CheckoutError('Enter your employer', 'employer');
  if (!input.checkNumber.trim()) throw new CheckoutError('Enter your check / employee number', 'checkNumber');
  const account = input.account.replace(/\s+/g, '');
  if (!/^\d{10,16}$/.test(account)) throw new CheckoutError('Enter your Azania Bank salary account number (10–16 digits)', 'account');
  const monthly = monthlyInstalment(total, input.months);
  const aff = assessAffordability(monthly, input.netSalary);
  if (aff.status !== 'within') throw new CheckoutError(`The monthly instalment is ${aff.percent}% of your net salary. Azania Bank allows at most one third. Choose a longer term or a smaller basket.`, 'netSalary');
  if (!input.consents[0] || !input.consents[1]) throw new CheckoutError('Tick both consent boxes to sign', 'consents');
  if (!signatureMatches(input.signature, c.name)) throw new CheckoutError('Type your full name to sign', 'signature');

  const signedAt = new Date();
  const schedule = buildSchedule(total, input.months, signedAt);
  const consents = CONTRACT_CONSENTS.map((text) => ({ text, acceptedAt: signedAt.toISOString() }));

  const { order, app, cno } = await prisma.$transaction(async (tx) => {
    await reserveStock(tx, brand, lines);
    const seq = await nextNumber(tx, `order:${brand}`, brand === 'mruk' ? 10_500 : 20_400);
    const cseq = await nextNumber(tx, 'contract', 88_100);
    const number = orderNumber(brand, seq);
    const o = await tx.order.create({
      data: {
        number,
        brandKey: brand,
        customerId: input.customerId ?? null,
        contactName: c.name,
        contactPhone: c.phone,
        contactEmail: (input.email ?? '').slice(0, 160),
        region,
        addressLine: (input.address ?? '').slice(0, 240),
        channel: input.channel,
        paymentMethod: 'salary_advance',
        status: 'bank_review',
        subtotal,
        discount,
        discountCode,
        deliveryFee: delivery,
        total,
        months: input.months,
        branch: region,
        consentAt: signedAt,
        items: { create: lines.map((l) => ({ productId: l.productId, name: l.name, model: l.model, price: l.price, qty: l.qty })) },
        events: { create: [{ status: 'placed', note: 'Order placed', actor: 'customer' }, { status: 'bank_review', note: 'Salary Advance submitted to Azania Bank', actor: 'system' }] },
        payments: { create: { method: 'salary_advance', amount: total, status: 'pending' } },
      },
    });
    if (discountCode) await countCodeUse(tx, discountCode);
    const a = await tx.salaryAdvanceApplication.create({
      data: {
        orderId: o.id,
        fullName: c.name,
        phone: c.phone,
        email: (input.email ?? '').slice(0, 160),
        nidaEnc: encrypt(nida),
        nidaLast4: nida.replace(/\D/g, '').slice(-4),
        employer: input.employer.trim().slice(0, 160),
        checkNumber: input.checkNumber.trim().slice(0, 40),
        jobTitle: input.jobTitle.trim().slice(0, 120),
        netSalaryEnc: encrypt(String(input.netSalary)),
        accountEnc: encrypt(account),
        accountLast4: account.slice(-4),
        termMonths: input.months,
        monthly,
        total,
        ratioPercent: aff.percent,
        status: 'submitted',
        channel: input.channel,
        schedule: { create: schedule.map((s) => ({ n: s.n, dueDate: s.dueDate, amount: s.amount })) },
      },
    });
    return { order: o, app: a, cno: contractNumber(cseq) };
  });

  // Contract PDF (stored with the order).
  const brandRow = await prisma.brand.findUniqueOrThrow({ where: { key: brand } });
  const pdf = await contractPdf({
    number: cno,
    signedAt,
    seller: { legal: brandRow.legal, logoPng: await brandLogo(brand) },
    azaniaLogoPng: await azaniaLogo(),
    customer: { name: c.name, nida, jobTitle: input.jobTitle, employer: input.employer, checkNumber: input.checkNumber, account: `•••• ${account.slice(-4)}`, phone: c.phone },
    orderNumber: order.number,
    items: lines,
    total,
    months: input.months,
    monthly,
    firstDeduction: firstDeductionDate(signedAt),
    schedule,
    terms: contractTerms(input.months, fmtTZS(monthly), fmtDate(firstDeductionDate(signedAt))),
    signature: input.signature.trim(),
    consents,
    signerIp: input.signerIp,
  });
  const pdfKey = `contracts/${cno}.pdf`;
  await integrations.storage.put(pdfKey, pdf, 'application/pdf');
  await prisma.contract.create({ data: { number: cno, applicationId: app.id, pdfKey, sha256: sha256(Buffer.from(pdf)), signedAt, signerName: input.signature.trim(), signerIp: input.signerIp ?? '', consents } });

  const sub = await integrations.bank.submitAdvance({ orderNumber: order.number, contractNumber: cno, fullName: c.name, phone: c.phone, nida, employer: input.employer, checkNumber: input.checkNumber, netSalary: input.netSalary, account, total, months: input.months, monthly });
  await prisma.salaryAdvanceApplication.update({ where: { id: app.id }, data: { bankReference: sub.bankReference } });

  if (!cartOverride) await clearCart(brand);
  await emitTaskEvent({ type: 'advance.submitted', brand, number: order.number, applicationId: app.id });
  await checkStock(lines.map((l) => l.productId));
  await notifyCustomer(c.phone, `${brandName(brand)}: order ${order.number} received. Your Pay Later plan (${input.months} x ${fmtTZS(monthly)}) is with Azania Bank for review. Contract ${cno}.`);
  return { number: order.number, contract: cno };
}

export function brandName(b: string) {
  return b === 'skywood' ? 'Skywood' : 'Mr UK';
}

export async function notifyCustomer(phone: string, text: string) {
  try {
    await integrations.sms.send(phone, text);
  } catch {
    /* notifications never block the order */
  }
}

export async function issueInvoice(tx: Prisma.TransactionClient, orderId: string, amount: number, status: 'issued' | 'paid') {
  const existing = await tx.invoice.findFirst({ where: { orderId, status: { not: 'void' } } });
  if (existing) {
    // An edited order (Order desk) changes the amount of an invoice not yet paid.
    const data = { ...(status === 'paid' && existing.status !== 'paid' ? { status: 'paid' } : {}), ...(existing.status !== 'paid' && existing.amount !== amount ? { amount } : {}) };
    if (Object.keys(data).length) return tx.invoice.update({ where: { id: existing.id }, data });
    return existing;
  }
  const n = await nextNumber(tx, 'invoice', 1_500);
  return tx.invoice.create({ data: { number: `INV-${new Date().getUTCFullYear()}-${String(n).padStart(5, '0')}`, orderId, amount, status } });
}

/** Mock hosted payment: card or Azania account. */
export async function capturePayment(number: string, method: 'card' | 'azania_account', details: { cardNumber?: string; expiry?: string; cvc?: string; account?: string; pin?: string }) {
  const order = await prisma.order.findUnique({ where: { number } });
  if (!order || order.status !== 'placed' || order.paymentMethod !== method) throw new CheckoutError('This order is not awaiting payment');
  await assertMethodOpen(order.brandKey as BrandKey, method);
  if (order.reservedUntil && order.reservedUntil < new Date()) {
    await releaseExpiredReservations();
    throw new CheckoutError('This payment window has expired and the items were released. Please place the order again.');
  }
  let ok = false;
  let reference = '';
  let message = '';
  if (method === 'card') {
    const digits = (details.cardNumber ?? '').replace(/\D/g, '');
    // Mock gateway: Luhn-valid test card 4242 4242 4242 4242 succeeds; 4000 0000 0000 0002 is declined.
    ok = digits === '4242424242424242' && /^\d{2}\/\d{2}$/.test(details.expiry ?? '') && /^\d{3,4}$/.test(details.cvc ?? '');
    message = ok ? 'Card payment approved' : digits === '4000000000000002' ? 'Card declined by issuer' : 'Card details are not valid (use test card 4242 4242 4242 4242)';
    reference = ok ? `CARD-${Date.now().toString(36).toUpperCase()}` : '';
  } else {
    const r = await integrations.bank.chargeAccount({ account: details.account ?? '', pin: details.pin ?? '', amount: order.total, reference: order.number });
    ok = r.ok;
    reference = r.reference;
    message = r.message;
  }
  if (!ok) {
    await prisma.payment.updateMany({ where: { orderId: order.id, status: 'pending' }, data: { status: 'failed' } });
    await prisma.payment.create({ data: { orderId: order.id, method, amount: order.total, status: 'pending' } });
    throw new CheckoutError(message);
  }
  await prisma.$transaction(async (tx) => {
    // Guarded: a replayed or concurrent capture of the same order finds it no longer 'placed'.
    const r = await tx.order.updateMany({ where: { id: order.id, status: 'placed' }, data: { status: 'approved', reservedUntil: null } });
    if (r.count !== 1) throw new CheckoutError('This order is not awaiting payment');
    await tx.orderEvent.create({ data: { orderId: order.id, status: 'approved', note: `Payment confirmed (${paymentLabel(method)})`, actor: 'system' } });
    await tx.payment.updateMany({ where: { orderId: order.id, status: 'pending' }, data: { status: 'captured', reference } });
    await issueInvoice(tx, order.id, order.total, 'paid');
  });
  await emitTaskEvent({ type: 'order.paid', brand: order.brandKey, number: order.number, method });
  await notifyCustomer(order.contactPhone, `${brandName(order.brandKey)}: payment received for order ${order.number}, ${fmtTZS(order.total)}. We are packing your order.`);
}

/** Cancel unpaid orders whose reservation expired and return their stock. */
export async function releaseExpiredReservations() {
  const expired = await prisma.order.findMany({ where: { status: 'placed', reservedUntil: { lt: new Date() } }, select: { id: true, number: true, brandKey: true, items: { select: { productId: true } } } });
  for (const o of expired) {
    const released = await prisma.$transaction(async (tx) => {
      const r = await tx.order.updateMany({ where: { id: o.id, status: 'placed' }, data: { status: 'cancelled', reservedUntil: null } });
      if (r.count !== 1) return false;
      await restock(tx, o.id);
      await tx.orderEvent.create({ data: { orderId: o.id, status: 'cancelled', note: 'Payment not completed in time; stock released', actor: 'system' } });
      await tx.payment.updateMany({ where: { orderId: o.id, status: 'pending' }, data: { status: 'failed' } });
      return true;
    });
    if (released) {
      await emitTaskEvent({ type: 'order.status', brand: o.brandKey, number: o.number, from: 'placed', to: 'cancelled', reason: 'expired' });
      await checkStock(o.items.map((i) => i.productId));
    }
  }
  return expired.length;
}

/** What Finance records when it marks a confirmed order paid (cash, bank transfer, other). */
export type ReceivedPayment = { amount: number; via: 'cash' | 'bank_transfer' | 'other'; reference: string };
export const RECEIVED_VIA_LABEL: Record<ReceivedPayment['via'], string> = { cash: 'Cash', bank_transfer: 'Bank transfer', other: 'Other' };

/** Staff-driven order status change, with stock release and customer SMS. */
export async function transitionOrder(number: string, to: OrderStatus, actor: string, note = '', received?: ReceivedPayment) {
  const o = await prisma.order.findUnique({ where: { number }, include: { advance: true } });
  if (!o) throw new Error('Order not found');
  assertOrderTransition(o.status as OrderStatus, to);
  const financePaid = to === 'approved' && o.status === 'confirmed' && o.paymentMethod !== 'pay_on_delivery';
  if (financePaid) {
    // No partial-payment model: the amount received must be the full order total.
    if (!received) throw new Error('Enter the amount, method and reference of the payment');
    if (received.amount !== o.total) throw new Error(`The amount must be the full order total, ${fmtTZS(o.total)}`);
    if (received.via === 'bank_transfer' && !received.reference) throw new Error('Enter the bank transfer reference');
  }
  const payLaterLoan = o.paymentMethod === 'salary_advance' && o.status === 'bank_review' ? await assertPayLaterTransition(o.id, to) : false;
  if (!payLaterLoan && o.paymentMethod === 'salary_advance' && o.status === 'bank_review' && (to === 'approved' || to === 'rejected')) {
    throw new Error('Azania Bank decides earlier Salary Advance orders: ask for the decision on the Salary Advance history page');
  }
  let reversal: Awaited<ReturnType<typeof applyPayLaterCancel>> = null;
  if (to === 'bank_review' && o.paymentMethod !== 'salary_advance') throw new Error('Only Pay Later orders wait for Azania Bank');
  await prisma.$transaction(async (tx) => {
    // Pay Later (Azania Partner Advance): cancellation policy (DRAFT) — completed loan → reversal due.
    if (to === 'cancelled' && o.paymentMethod === 'salary_advance') reversal = await applyPayLaterCancel(tx, o, actor);
    const r = await tx.order.updateMany({ where: { id: o.id, status: o.status }, data: { status: to, reservedUntil: null } });
    if (r.count !== 1) throw new Error('Order changed meanwhile, reload and try again');
    await tx.orderEvent.create({ data: { orderId: o.id, status: to, note, actor } });
    if (releasesStock(to)) {
      await restock(tx, o.id);
      await tx.payment.updateMany({ where: { orderId: o.id, status: 'captured' }, data: { status: 'refunded' } });
      // Nothing was collected (e.g. pay on delivery): the open payment is closed, as when a reservation expires.
      await tx.payment.updateMany({ where: { orderId: o.id, status: 'pending' }, data: { status: 'failed' } });
      await tx.invoice.updateMany({ where: { orderId: o.id }, data: { status: 'void' } });
    }
    if (to === 'confirmed') {
      // Order desk confirmed by phone: the invoice the customer receives.
      await issueInvoice(tx, o.id, o.total, 'issued');
    }
    if (financePaid && received) {
      // Finance saw the money (cash, bank transfer): record amount, method and reference; mark the invoice paid.
      const r = await tx.payment.updateMany({ where: { orderId: o.id, status: 'pending' }, data: { status: 'captured', amount: received.amount, receivedVia: received.via, reference: received.reference } });
      if (r.count === 0) await tx.payment.create({ data: { orderId: o.id, method: o.paymentMethod, amount: received.amount, status: 'captured', receivedVia: received.via, reference: received.reference } });
      await issueInvoice(tx, o.id, o.total, 'paid');
    }
    if (to === 'approved' && o.status === 'placed') {
      // Staff confirmed the payment (e.g. seen on the bank statement): record it and issue the paid invoice.
      await tx.payment.updateMany({ where: { orderId: o.id, status: 'pending' }, data: { status: 'captured', reference: 'STAFF-CONFIRMED' } });
      await issueInvoice(tx, o.id, o.total, 'paid');
    }
    if (to === 'delivered' && o.paymentMethod === 'salary_advance') {
      // Pay Later split: the cash part is collected on delivery.
      const cash = await tx.payment.updateMany({ where: { orderId: o.id, method: 'cash', status: 'pending' }, data: { status: 'captured', reference: 'CASH-ON-DELIVERY' } });
      if (cash.count) await issueInvoice(tx, o.id, o.total, 'paid');
    }
    if (to === 'delivered' && o.paymentMethod === 'pay_on_delivery') {
      await tx.payment.updateMany({ where: { orderId: o.id, status: 'pending' }, data: { status: 'captured', reference: 'POD-CASH' } });
      await issueInvoice(tx, o.id, o.total, 'paid');
    }
    if (to === 'cancelled' && o.advance && ['submitted', 'approved'].includes(o.advance.status)) {
      await tx.salaryAdvanceApplication.update({ where: { id: o.advance.id }, data: { status: 'rejected', decisionNote: 'Order cancelled' } });
    }
  });
  await emitTaskEvent({ type: 'order.status', brand: o.brandKey, number: o.number, from: o.status as OrderStatus, to, staffConfirmed: staffConfirmed(o.paymentMethod) }, actor);
  // After the order event (which closes the order's open tasks): Finance reverses the loan.
  if (reversal) await emitTaskEvent(reversal, actor);
  if (releasesStock(to)) await checkOrderStock(o.id);
  // Loyalty (DEFAULT rules, server/loyalty.ts): earn on delivery, reverse on cancel/reject. Never blocks the order change.
  try {
    if (to === 'delivered') await awardOrderPoints(o.id);
    else if (releasesStock(to)) await reverseOrderPoints(o.id, `Order ${o.number} ${to}`);
  } catch (e) {
    console.error('[loyalty]', e instanceof Error ? e.message : 'unknown error');
  }
  // Pay Later: the cash part (order total minus the Azania loan) is collected at the door; a cancel reverses the loan.
  const loan = o.paymentMethod === 'salary_advance' ? await prisma.advanceLoan.findUnique({ where: { orderId: o.id }, select: { cashAmount: true, status: true } }) : null;
  const cashDue = loan && loan.cashAmount > 0 && loan.status === 'COMPLETED' ? ` Please have ${fmtTZS(loan.cashAmount)} in cash ready.` : '';
  const msg: Partial<Record<OrderStatus, string>> = {
    ...(o.status === 'placed' ? { approved: `is confirmed: payment of ${fmtTZS(o.total)} received. We are preparing it` } : {}),
    ...(o.status === 'confirmed'
      ? { approved: o.paymentMethod === 'pay_on_delivery' ? `is ready for dispatch. Please have ${fmtTZS(o.total)} ready on delivery` : `payment of ${fmtTZS(o.total)} received. We are preparing it` }
      : {}),
    confirmed: `is confirmed. Invoice total: ${fmtTZS(o.total)}`,
    packed: 'is packed at our warehouse',
    out_for_delivery: `is out for delivery. Our team will call before arrival.${cashDue}`.replace(/\.$/, ''),
    delivered: 'has been delivered. Thank you for shopping with us',
    cancelled: loan?.status === 'REVERSAL_DUE' ? 'has been cancelled. Nothing more is due to us; we have asked Azania Bank to reverse your Pay Later loan. For repayment questions contact Azania Bank' : 'has been cancelled',
  };
  if (msg[to]) await notifyCustomer(o.contactPhone, `${brandName(o.brandKey)}: order ${o.number} ${msg[to]}.`);
}

/**
 * Order desk: change the items of a new order after calling the customer (quantities, add or remove products).
 * Prices are always the website price: lines kept keep the price the customer saw; new lines take today's
 * price (with any live flash deal). Stock is reserved or released for the difference, atomically. A discount
 * code is applied again at its percentage. The invoice, if one exists and is unpaid, follows the new total.
 */
export async function editOrderItems(number: string, lines: { productId: string; qty: number }[], actor: string) {
  const o = await prisma.order.findUnique({ where: { number }, include: { items: true } });
  if (!o) throw new Error('Order not found');
  if (o.status !== 'placed') throw new Error('Only new orders can be changed. Send it back to the Order desk first.');
  const want = new Map<string, number>();
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 0 || l.qty > 20) throw new Error('Quantities must be whole numbers from 0 to 20');
    want.set(l.productId, (want.get(l.productId) ?? 0) + l.qty);
  }
  for (const [id, q] of want) if (q === 0) want.delete(id);
  if (!want.size) throw new Error('An order needs at least one product. Cancel the order instead.');
  const flash = await flashDiscounts(o.brandKey as BrandKey);
  const products = await prisma.product.findMany({ where: { id: { in: [...want.keys()] }, brandKey: o.brandKey }, select: { id: true, name: true, model: true, price: true, hidden: true, images: true, description: true, features: true } });
  const changes: string[] = [];
  await prisma.$transaction(async (tx) => {
    const have = new Map(o.items.map((i) => [i.productId, i]));
    for (const [pid, q] of want) {
      const old = have.get(pid);
      const diff = q - (old?.qty ?? 0);
      if (!old) {
        const p = products.find((x) => x.id === pid);
        if (!p || !isListable(p) || p.price <= 0) throw new Error('That product is not on sale on this store');
        const price = Math.round(p.price * (1 - flash(pid) / 100));
        await tx.orderItem.create({ data: { orderId: o.id, productId: pid, name: p.name, model: p.model, price, qty: q } });
        changes.push(`+${q} ${p.model}`);
      } else if (diff !== 0) {
        await tx.orderItem.update({ where: { id: old.id }, data: { qty: q } });
        changes.push(`${old.model} ${old.qty}→${q}`);
      }
      if (diff > 0) {
        const r = await tx.product.updateMany({ where: { id: pid, stock: { gte: diff } }, data: { stock: { decrement: diff } } });
        if (r.count !== 1) throw new Error(`Not enough stock for ${products.find((x) => x.id === pid)?.model ?? old?.model ?? 'that product'}`);
      } else if (diff < 0) {
        await tx.product.update({ where: { id: pid }, data: { stock: { increment: -diff } } });
      }
    }
    for (const old of o.items) {
      if (want.has(old.productId)) continue;
      await tx.orderItem.delete({ where: { id: old.id } });
      await tx.product.update({ where: { id: old.productId }, data: { stock: { increment: old.qty } } });
      changes.push(`−${old.qty} ${old.model}`);
    }
    if (!changes.length) return;
    const items = await tx.orderItem.findMany({ where: { orderId: o.id } });
    const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
    const code = o.discountCode ? await tx.discountCode.findUnique({ where: { code: o.discountCode } }) : null;
    const discount = code && code.percent > 0 ? Math.round((subtotal * code.percent) / 100) : Math.min(o.discount, subtotal);
    // Same delivery rule as checkout (free in Dar es Salaam from the threshold).
    let fee = o.deliveryFee;
    try {
      fee = deliveryFee(o.region, subtotal);
    } catch {
      // region not in the list (shop sale): keep the fee charged
    }
    const total = subtotal - discount + fee;
    await tx.order.update({ where: { id: o.id }, data: { subtotal, discount, deliveryFee: fee, total } });
    await tx.payment.updateMany({ where: { orderId: o.id, status: 'pending' }, data: { amount: total } });
    const inv = await tx.invoice.findFirst({ where: { orderId: o.id, status: 'issued' } });
    if (inv) await tx.invoice.update({ where: { id: inv.id }, data: { amount: total } });
    await tx.orderEvent.create({ data: { orderId: o.id, status: 'placed', note: `Items changed: ${changes.join(', ')}`.slice(0, 300), actor } });
  });
  stockChanged();
  await checkStock([...new Set([...want.keys(), ...o.items.map((i) => i.productId)])]);
  return changes;
}

/** Record Azania Bank's decision on an application (admin action or bank callback). */
export async function decideAdvance(applicationId: string, decision: 'approved' | 'rejected', actor: string, note = '') {
  const a = await prisma.salaryAdvanceApplication.findUnique({ where: { id: applicationId }, include: { order: true } });
  if (!a) throw new Error('Application not found');
  assertAdvanceTransition(a.status as AdvanceStatus, decision);
  await prisma.$transaction(async (tx) => {
    await tx.salaryAdvanceApplication.update({ where: { id: a.id }, data: { status: decision, decidedAt: new Date(), decidedBy: actor, decisionNote: note.slice(0, 500) } });
    if (a.order.status === 'bank_review') {
      await tx.order.update({ where: { id: a.orderId }, data: { status: decision, events: { create: { status: decision, note: decision === 'approved' ? 'Salary Advance approved by Azania Bank' : `Salary Advance declined${note ? `: ${note}` : ''}`, actor } } } });
      await tx.payment.updateMany({ where: { orderId: a.orderId, status: 'pending' }, data: { status: decision === 'approved' ? 'captured' : 'failed', reference: a.bankReference } });
      if (decision === 'approved') await issueInvoice(tx, a.orderId, a.total, 'paid');
      else await restock(tx, a.orderId);
    }
  });
  await emitTaskEvent({ type: 'advance.decided', brand: a.order.brandKey, number: a.order.number, applicationId: a.id, decision }, actor);
  if (decision === 'rejected') await checkOrderStock(a.orderId);
  await notifyCustomer(
    a.phone,
    decision === 'approved'
      ? `${brandName(a.order.brandKey)}: Azania Bank approved your Pay Later plan for order ${a.order.number}. ${a.termMonths} x ${fmtTZS(a.monthly)}. We are packing your order.`
      : `${brandName(a.order.brandKey)}: Azania Bank could not approve Pay Later for order ${a.order.number}. Please contact support for other payment options.`,
  );
}

/** Ask the bank adapter for a decision (mock: affordability rule). */
export async function requestBankDecision(applicationId: string, actor: string) {
  const a = await prisma.salaryAdvanceApplication.findUniqueOrThrow({ where: { id: applicationId } });
  const d = await integrations.bank.decideAdvance(a.bankReference, { monthly: a.monthly, netSalary: Number(decrypt(a.netSalaryEnc)) });
  if (d.status === 'pending') return d;
  await decideAdvance(applicationId, d.status, actor, d.note);
  return d;
}

/** Contract PDF bytes (regenerated for seeded contracts without a stored PDF). */
export async function contractFile(contractNo: string) {
  const ct = await prisma.contract.findUnique({ where: { number: contractNo }, include: { application: { include: { order: { include: { items: true } }, schedule: { orderBy: { n: 'asc' } } } } } });
  if (!ct) return null;
  if (ct.pdfKey) {
    const f = await integrations.storage.get(ct.pdfKey);
    if (f) return { ...f, order: ct.application.order };
  }
  const a = ct.application;
  const brandRow = await prisma.brand.findUniqueOrThrow({ where: { key: a.order.brandKey } });
  const pdf = await contractPdf({
    number: ct.number,
    signedAt: ct.signedAt,
    seller: { legal: brandRow.legal, logoPng: await brandLogo(a.order.brandKey) },
    azaniaLogoPng: await azaniaLogo(),
    customer: { name: a.fullName, nida: decrypt(a.nidaEnc), jobTitle: a.jobTitle, employer: a.employer, checkNumber: a.checkNumber, account: `•••• ${a.accountLast4}`, phone: a.phone },
    orderNumber: a.order.number,
    items: a.order.items,
    total: a.total,
    months: a.termMonths,
    monthly: a.monthly,
    firstDeduction: firstDeductionDate(ct.signedAt),
    schedule: a.schedule,
    terms: contractTerms(a.termMonths, fmtTZS(a.monthly), fmtDate(firstDeductionDate(ct.signedAt))),
    signature: ct.signerName,
    consents: ct.consents as { text: string; acceptedAt: string }[],
  });
  const key = `contracts/${ct.number}.pdf`;
  await integrations.storage.put(key, pdf, 'application/pdf');
  await prisma.contract.update({ where: { id: ct.id }, data: { pdfKey: key, sha256: sha256(Buffer.from(pdf)) } });
  return { data: pdf, contentType: 'application/pdf', order: a.order };
}

export async function invoiceFile(invoiceNo: string) {
  const inv = await prisma.invoice.findUnique({ where: { number: invoiceNo }, include: { order: { include: { items: true, brand: true } } } });
  if (!inv) return null;
  const o = inv.order;
  const pdf = await invoicePdf({
    number: inv.number,
    issuedAt: inv.issuedAt,
    status: inv.status,
    seller: { legal: o.brand.legal, logoPng: await brandLogo(o.brandKey), email: o.brand.supportEmail },
    orderNumber: o.number,
    customer: { name: o.contactName, phone: o.contactPhone, region: o.region },
    items: o.items,
    deliveryFee: o.deliveryFee,
    discount: o.discount,
    total: o.total,
    paymentMethod: paymentLabel(o.paymentMethod as PaymentMethod),
  });
  return { data: pdf, contentType: 'application/pdf', order: o };
}

// Walk-in / manual sales (Admin › Invoices › Create invoice) -----------------------------------------

export interface ShopSaleInput {
  brand: BrandKey;
  name: string;
  phone: string;
  email: string;
  region: string;
  address: string;
  lines: { productId: string; qty: number }[];
  discount: number;
  deliveryFee: number;
  method: 'cash' | 'bank_transfer' | 'card_terminal';
  paid: boolean;
  /** true: the customer took the goods in the shop; false: deliver (goes to the warehouse queue). */
  collected: boolean;
}

/**
 * Record a sale made in the shop or by phone: an order (channel "shop") with catalogue prices, stock taken
 * off at once, the payment, and its tax invoice (paid or issued). Returns the order and invoice numbers.
 */
export async function createShopSale(input: ShopSaleInput, actor: string) {
  const phone = normalizeTzPhone(input.phone);
  if (!phone) throw new CheckoutError('Enter a valid Tanzanian mobile number, e.g. 0754 000 214', 'phone');
  const qty = new Map<string, number>();
  for (const l of input.lines) qty.set(l.productId, (qty.get(l.productId) ?? 0) + l.qty);
  if (!qty.size) throw new CheckoutError('Add at least one item', 'lines');
  const products = await prisma.product.findMany({ where: { id: { in: [...qty.keys()] }, brandKey: input.brand } });
  if (products.length !== qty.size) throw new CheckoutError('An item is not in this brand\'s catalogue', 'lines');
  const unpriced = products.find((p) => p.price <= 0);
  if (unpriced) throw new CheckoutError(`${unpriced.name} (${unpriced.model}) has no price yet. Set its price in Products first.`, 'lines');
  const lines = products.map((p) => ({ productId: p.id, name: p.name, model: p.model, price: p.price, qty: qty.get(p.id)! }));
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  if (input.discount > subtotal) throw new CheckoutError('The discount cannot be more than the items', 'discount');
  const total = subtotal - input.discount + input.deliveryFee;
  const status: OrderStatus = input.collected ? 'delivered' : 'approved';
  const customer = await prisma.customer.findUnique({ where: { phone }, select: { id: true, deletedAt: true } });
  const result = await prisma.$transaction(async (tx) => {
    for (const l of lines) {
      const r = await tx.product.updateMany({ where: { id: l.productId, stock: { gte: l.qty } }, data: { stock: { decrement: l.qty } } });
      if (r.count !== 1) throw new CheckoutError(`Only ${products.find((p) => p.id === l.productId)?.stock ?? 0} of ${l.name} in stock`, 'lines');
    }
    const seq = await nextNumber(tx, `order:${input.brand}`, input.brand === 'mruk' ? 10_500 : 20_400);
    const o = await tx.order.create({
      data: {
        number: orderNumber(input.brand, seq),
        brandKey: input.brand,
        customerId: customer && !customer.deletedAt ? customer.id : null,
        contactName: input.name,
        contactPhone: phone,
        contactEmail: input.email,
        region: input.region,
        addressLine: input.address,
        branch: input.region,
        channel: 'shop',
        paymentMethod: input.method,
        status,
        subtotal,
        discount: input.discount,
        deliveryFee: input.deliveryFee,
        total,
        items: { create: lines.map((l) => ({ productId: l.productId, name: l.name, model: l.model, price: l.price, qty: l.qty })) },
        events: { create: [{ status: 'placed', note: `Shop sale recorded by ${actor}`, actor }, { status, note: input.collected ? 'Collected by the customer in the shop' : 'To deliver', actor }] },
        payments: { create: { method: input.method, amount: total, status: input.paid ? 'captured' : 'pending', reference: input.paid ? `SHOP-${seq}` : '' } },
      },
    });
    const inv = await issueInvoice(tx, o.id, total, input.paid ? 'paid' : 'issued');
    return { order: o, invoice: inv };
  });
  stockChanged();
  await checkStock(lines.map((l) => l.productId));
  if (status === 'approved') await emitTaskEvent({ type: 'order.placed', brand: input.brand, number: result.order.number, status, method: input.method as unknown as PaymentMethod }, actor);
  if (status === 'delivered' && result.order.customerId) {
    try {
      await awardOrderPoints(result.order.id);
    } catch (e) {
      console.error('[loyalty]', e instanceof Error ? e.message : 'unknown error');
    }
  }
  return { number: result.order.number, invoice: result.invoice.number, total };
}

/** Public link to an order's invoice PDF (signed; no login needed), for SMS / WhatsApp / email. */
export function invoiceLink(orderNumber: string, appUrl: string): string {
  return `${appUrl.replace(/\/$/, '')}/api/orders/${orderNumber}/invoice?t=${confirmationToken(orderNumber)}`;
}

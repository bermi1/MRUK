import 'server-only';
import { cookies } from 'next/headers';
import { decrypt, encrypt, prisma, sha256 } from '@bt/db';
import {
  assertLoanTransition,
  assertSettlementTransition,
  cancellationOutcome,
  CANCELLATION_POLICY_DRAFT,
  fmtTZS,
  isLoanTenor,
  isOtp,
  isSettlementStatus,
  maskAccount,
  normaliseAccount,
  normalizeTzPhone,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_SECONDS,
  orderNumber,
  PAY_LATER_OFF_MESSAGE,
  settlementBatchDate,
  settlementDueBy,
  splitPayment,
  TOKEN_TTL_SECONDS,
  type LoanStatus,
  type SettlementStatus,
} from '@bt/core';
import { asAzaniaError, AzaniaAdvanceError, type LoanResult } from '@bt/integrations';
import type { BrandKey } from '@/lib/types';
import { audit } from './audit';
import { addToCart, consumeCart, getCart } from './cart';
import { env } from './env';
import { integrations } from './integrations';
import { brandName, CheckoutError, countCodeUse, issueInvoice, nextNumber, notifyCustomer, releaseExpiredReservations, reserveStock, restock, validateContact } from './orders';
import { markReversalDue } from './azania-cancel';
import { payLaterLive } from './paylater';
import { clientIp, hit } from './ratelimit';
import { checkStock, emitTaskEvent } from './tasks';

/**
 * Pay Later through Azania Bank's Partner Advance API (see docs/integrations/AZANIA-ADVANCE.md).
 *
 * Customer steps keep their state in an encrypted, httpOnly cookie (account number, single-use bank
 * token, limit): nothing bank-related is ever sent to the browser except the masked account and the limit.
 * Retry safety: the AdvanceLoan row (PENDING, unique per order and per idempotency key) is written with
 * the order BEFORE /loan-request; an unusable answer leaves it UNKNOWN for Finance and is never retried.
 */

export class PayLaterError extends CheckoutError {
  constructor(
    message: string,
    public code: string,
    field?: string,
    public attemptsLeft?: number,
  ) {
    super(message, field);
    this.name = 'PayLaterError';
  }
}

/** Customer-facing messages never reveal whether an account exists at Azania Bank. */
export const PL_MESSAGES = {
  generic: "We couldn't start Pay Later with these details. Check the account number, or choose another way to pay.",
  account: 'Enter your Azania Bank account number (10 to 16 digits).',
  resendWait: 'Please wait a minute before requesting a new code.',
  bankDown: 'Azania Bank is not responding right now. Please try again later, or choose another way to pay.',
  otpFormat: 'Enter the 6-digit code from the SMS.',
  otpWrong: 'That code is not correct. Please try again.',
  otpExpired: 'This code has expired. Request a new code.',
  otpTooMany: 'Too many incorrect codes. Please start again, or choose another way to pay.',
  session: 'Your Azania Bank verification has expired. Request a new code to continue.',
  declined: 'Azania Bank could not approve this loan. You can pay another way; your cart is kept.',
  unavailable: 'Pay Later is not available yet. Please choose another way to pay.',
} as const;

const COOKIE = 'bt_pl';
const acctRef = (account: string) => sha256(`acct:${account}`).slice(0, 12);

interface PlSession {
  b: string;
  a: string;
  /** OTP sent at (ms). */
  s: number;
  /** Wrong codes entered for the current OTP. */
  n: number;
  t?: string;
  l?: number;
  ta?: number;
}

async function readSession(brand: string): Promise<PlSession | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  try {
    const s = JSON.parse(decrypt(raw)) as PlSession;
    return s.b === brand && normaliseAccount(s.a) ? s : null;
  } catch {
    return null;
  }
}

async function writeSession(s: PlSession | null) {
  const jar = await cookies();
  if (!s) jar.delete(COOKIE);
  else jar.set(COOKIE, encrypt(JSON.stringify(s)), { httpOnly: true, secure: env.isProd, sameSite: 'strict', path: '/', maxAge: TOKEN_TTL_SECONDS + 5 * 60 });
}

/** Never sell on a mock bank in a real production store (mirrors the mock card gateway rule). */
async function assertOpen(brand: BrandKey) {
  if (!(await payLaterLive(brand))) throw new PayLaterError(PAY_LATER_OFF_MESSAGE, 'off', 'method');
  if (!integrations.advance.live && !env.mockPayments) throw new PayLaterError(PL_MESSAGES.unavailable, 'unavailable', 'method');
}

async function bankAudit(action: string, brand: string, account: string, data: Record<string, string | number | boolean>, entityId = '') {
  await audit('customer', action, 'AdvanceLoan', entityId, { brand, acct: acctRef(account), ...data }).catch(() => undefined);
}

// Step 1: account → OTP --------------------------------------------------------------------

export async function startPayLater(brand: BrandKey, input: string) {
  await assertOpen(brand);
  const account = normaliseAccount(input);
  if (!account) throw new PayLaterError(PL_MESSAGES.account, 'account', 'account');
  const prev = await readSession(brand);
  if (prev && prev.a === account && Date.now() - prev.s < OTP_RESEND_SECONDS * 1000) throw new PayLaterError(PL_MESSAGES.resendWait, 'resendWait');
  // Rate limits (DEFAULT): 3 per account per 15 min, 10 per IP per hour.
  try {
    await hit(`pl-check:acct:${account}`, 3, 15 * 60);
    await hit(`pl-check:ip:${await clientIp()}`, 10, 60 * 60);
  } catch {
    await bankAudit('paylater.check_user', brand, account, { outcome: 'rate_limited' });
    throw new PayLaterError('Too many attempts. Please try again later, or choose another way to pay.', 'rateLimited');
  }
  try {
    const r = await integrations.advance.checkUser(account);
    if (!r.exists || !r.otpSent) throw new AzaniaAdvanceError('account_not_active');
    await bankAudit('paylater.check_user', brand, account, { outcome: 'otp_sent' });
  } catch (e) {
    const az = asAzaniaError(e);
    const code = az ? az.code : 'error';
    await bankAudit('paylater.check_user', brand, account, { outcome: code });
    if (az?.ambiguous) throw new PayLaterError(PL_MESSAGES.bankDown, 'bankDown');
    throw new PayLaterError(PL_MESSAGES.generic, 'generic', 'account');
  }
  await writeSession({ b: brand, a: account, s: Date.now(), n: 0 });
  return { account: maskAccount(account), resendIn: OTP_RESEND_SECONDS, attemptsLeft: OTP_MAX_ATTEMPTS };
}

// Step 2: OTP → limit ----------------------------------------------------------------------

export async function verifyPayLaterOtp(brand: BrandKey, otp: string) {
  await assertOpen(brand);
  const s = await readSession(brand);
  if (!s) throw new PayLaterError(PL_MESSAGES.session, 'session');
  if (!isOtp(otp)) throw new PayLaterError(PL_MESSAGES.otpFormat, 'otpFormat', 'otp', OTP_MAX_ATTEMPTS - s.n);
  let rlLeft: number;
  try {
    rlLeft = await hit(`pl-otp:acct:${s.a}`, OTP_MAX_ATTEMPTS, 15 * 60);
  } catch {
    throw new PayLaterError(PL_MESSAGES.otpTooMany, 'otpTooMany', 'otp', 0);
  }
  try {
    const r = await integrations.advance.verifyOtp(s.a, otp);
    await writeSession({ ...s, n: 0, t: r.verificationToken, l: Math.floor(r.limit), ta: Date.now() });
    await bankAudit('paylater.otp', brand, s.a, { outcome: 'verified' });
    return { account: maskAccount(s.a), limit: Math.floor(r.limit) };
  } catch (e) {
    const az = asAzaniaError(e);
    const code = az ? az.code : 'error';
    await bankAudit('paylater.otp', brand, s.a, { outcome: code });
    if (code === 'otp_incorrect') {
      const n = s.n + 1;
      await writeSession({ ...s, n });
      const left = Math.max(0, Math.min(OTP_MAX_ATTEMPTS - n, rlLeft));
      if (left === 0) throw new PayLaterError(PL_MESSAGES.otpTooMany, 'otpTooMany', 'otp', 0);
      throw new PayLaterError(PL_MESSAGES.otpWrong, 'otpWrong', 'otp', left);
    }
    if (code === 'otp_unavailable') throw new PayLaterError(s.n >= OTP_MAX_ATTEMPTS - 1 ? PL_MESSAGES.otpTooMany : PL_MESSAGES.otpExpired, s.n >= OTP_MAX_ATTEMPTS - 1 ? 'otpTooMany' : 'otpExpired', 'otp', 0);
    if (az?.ambiguous) throw new PayLaterError(PL_MESSAGES.bankDown, 'bankDown');
    console.warn('[paylater] otp step failed:', code);
    throw new PayLaterError(PL_MESSAGES.generic, 'generic');
  }
}

// Step 3: confirm → book the loan -----------------------------------------------------------

export interface PayLaterOrderInput {
  name: string;
  phone: string;
  email?: string;
  address: string;
  loanAmount: number;
  tenorMonths: number;
  expectedTotal: number;
  signature: string;
  consents: [boolean, boolean];
  idempotencyKey: string;
  channel: 'web' | 'app' | 'azania';
  customerId?: string | null;
}

export type PayLaterOutcome = { number: string; status: 'COMPLETED' | 'UNKNOWN' };

/**
 * Result for a repeated submit of the same confirm click. Bound to the brand and the order's contact phone
 * (PENTEST AZ-01): the answer carries a signed order link, so a key alone must not reveal someone's order.
 */
async function existingOutcome(key: string, brand: string, phone: string): Promise<PayLaterOutcome | null> {
  const l = await prisma.advanceLoan.findUnique({ where: { idempotencyKey: key }, include: { order: { select: { number: true, contactPhone: true } } } });
  if (!l) return null;
  if (l.brandKey !== brand || normalizeTzPhone(phone) !== l.order.contactPhone) throw new PayLaterError(PL_MESSAGES.session, 'session');
  if (l.status === 'FAILED') throw new PayLaterError(PL_MESSAGES.declined, 'declined');
  return { number: l.order.number, status: l.status === 'COMPLETED' || l.status === 'REVERSAL_DUE' || l.status === 'REVERSED' ? 'COMPLETED' : 'UNKNOWN' };
}

export async function placePayLaterOrder(brand: BrandKey, input: PayLaterOrderInput, signerIp: string): Promise<PayLaterOutcome> {
  await assertOpen(brand);
  const again = await existingOutcome(input.idempotencyKey, brand, input.phone);
  if (again) return again;
  const s = await readSession(brand);
  if (!s?.t || !s.l || !s.ta || Date.now() - s.ta > (TOKEN_TTL_SECONDS - 30) * 1000) throw new PayLaterError(PL_MESSAGES.session, 'session');
  if (!isLoanTenor(input.tenorMonths)) throw new PayLaterError('Choose 1, 2 or 3 months.', 'tenor', 'tenor');
  if (!input.consents[0] || !input.consents[1]) throw new PayLaterError('Tick both boxes to confirm.', 'consents', 'consents');

  await releaseExpiredReservations();
  const cart = await getCart(brand);
  if (!cart.lines.length) throw new CheckoutError('Your cart is empty');
  if (input.expectedTotal !== cart.total) throw new CheckoutError(`Your total has changed to ${fmtTZS(cart.total)}. Check the summary and confirm again.`, 'total');
  const c = validateContact({ ...input, region: cart.region });
  if (!input.signature.trim() || input.signature.trim().length < 4) throw new PayLaterError('Type your full name to sign.', 'signature', 'signature');
  const sp = splitPayment(cart.total, s.l, input.loanAmount);
  if (!sp.ok) throw new PayLaterError(sp.error === 'limit_too_low' ? 'Your Pay Later limit is too low for this order. Please pay another way.' : `Choose a loan amount between ${fmtTZS(10_000)} and ${fmtTZS(sp.maxLoan)}.`, sp.error, 'loanAmount');
  const { loan, cash } = sp.split;
  // Loan request limit (DEFAULT): 3 per account per 15 minutes; one loan per order is enforced by the unique orderId.
  try {
    await hit(`pl-loan:acct:${s.a}`, 3, 15 * 60);
  } catch {
    throw new PayLaterError('Too many attempts. Please try again later, or choose another way to pay.', 'rateLimited');
  }
  // The verification token is single use on our side too (PENTEST AZ-02): the cookie holding it can be copied
  // or replayed, and Azania has no idempotency key. One atomic claim per token, before any order or bank call.
  try {
    await hit(`pl-token:${sha256(s.t)}`, 1, TOKEN_TTL_SECONDS);
  } catch {
    throw new PayLaterError(PL_MESSAGES.session, 'session');
  }
  const signedAt = new Date();
  const consents = [
    { text: `Loan of ${fmtTZS(loan)} over ${input.tenorMonths} month(s) from Azania Bank; interest and total repayment confirmed by Azania Bank on approval.`, acceptedAt: signedAt.toISOString() },
    { text: `${cash > 0 ? `Pay ${fmtTZS(cash)} in cash on delivery or showroom pickup. ` : ''}Cancellation policy (draft): ${CANCELLATION_POLICY_DRAFT.join(' ')}`, acceptedAt: signedAt.toISOString() },
  ];

  let created: { orderId: string; number: string; loanRowId: string };
  try {
    created = await prisma.$transaction(async (tx) => {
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
          addressLine: input.address.slice(0, 240),
          channel: input.channel,
          paymentMethod: 'salary_advance',
          status: 'bank_review',
          subtotal: cart.subtotal,
          discount: cart.discount,
          discountCode: cart.discountCode && !cart.discountError ? cart.discountCode : null,
          deliveryFee: cart.delivery,
          total: cart.total,
          months: input.tenorMonths,
          branch: cart.region,
          consentAt: signedAt,
          items: { create: cart.lines.map((l) => ({ productId: l.productId, name: l.name, model: l.model, price: l.price, qty: l.qty })) },
          events: { create: [{ status: 'placed', note: 'Order placed', actor: 'customer' }, { status: 'bank_review', note: `Pay Later loan of ${fmtTZS(loan)} sent to Azania Bank`, actor: 'system' }] },
        },
      });
      if (cart.discountCode && !cart.discountError) await countCodeUse(tx, cart.discountCode);
      const l = await tx.advanceLoan.create({
        data: { orderId: o.id, brandKey: brand, idempotencyKey: input.idempotencyKey, accountEnc: encrypt(s.a), accountLast4: s.a.slice(-4), amount: loan, cashAmount: cash, tenorMonths: input.tenorMonths, status: 'PENDING', consents, signerName: input.signature.trim().slice(0, 120), signerIp: signerIp.slice(0, 64) },
      });
      return { orderId: o.id, number: o.number, loanRowId: l.id };
    });
  } catch (e) {
    if (e && typeof e === 'object' && (e as { code?: string }).code === 'P2002') {
      const r = await existingOutcome(input.idempotencyKey, brand, input.phone);
      if (r) return r;
    }
    throw e;
  }
  // The verification token is single use: forget it whatever happens next.
  await writeSession(null);
  await bankAudit('paylater.loan_request', brand, s.a, { order: created.number, amount: loan, tenor: input.tenorMonths, outcome: 'sent' }, created.loanRowId);

  let result: LoanResult | null = null;
  let err: AzaniaAdvanceError | null = null;
  try {
    result = await integrations.advance.requestLoan({ account: s.a, amount: loan, tenorMonths: input.tenorMonths, token: s.t });
  } catch (e) {
    err = asAzaniaError(e) ?? new AzaniaAdvanceError('network');
  }

  // The bank must book exactly what we asked for; any difference goes to finance as "needs bank check" (never auto-confirmed).
  if (result?.status === 'COMPLETED' && (Math.round(result.loanAmount) !== Math.round(loan) || Number(result.tenorMonths) !== input.tenorMonths)) {
    await bankAudit('paylater.loan_request', brand, s.a, { order: created.number, outcome: 'MISMATCH', bankAmount: result.loanAmount, bankTenor: result.tenorMonths }, created.loanRowId);
    result = null;
    err = new AzaniaAdvanceError('bad_response');
  }
  if (result?.status === 'COMPLETED') {
    await completeLoan(created.loanRowId, { loanId: result.loanId, cbsReference: result.cbsReferenceNumber, loanInterest: result.loanInterest, outstandingAmount: result.outstandingAmount }, 'system');
    await bankAudit('paylater.loan_request', brand, s.a, { order: created.number, outcome: 'COMPLETED' }, created.loanRowId);
    await checkStock(cart.lines.map((l) => l.productId));
    return { number: created.number, status: 'COMPLETED' };
  }
  if (err?.ambiguous) {
    // Outcome unknown: NEVER retry /loan-request. Finance checks with the bank and resolves it.
    await prisma.$transaction(async (tx) => {
      await tx.advanceLoan.update({ where: { id: created.loanRowId }, data: { status: 'UNKNOWN', failureReason: err!.code } });
      await tx.orderEvent.create({ data: { orderId: created.orderId, status: 'bank_review', note: 'Needs bank check: no clear answer from Azania Bank', actor: 'system' } });
    });
    await bankAudit('paylater.loan_request', brand, s.a, { order: created.number, outcome: `UNKNOWN:${err.code}` }, created.loanRowId);
    await emitTaskEvent({ type: 'loan.unknown', brand, number: created.number, account: maskAccount(s.a) });
    await notifyCustomer(c.phone, `${brandName(brand)}: order ${created.number} is saved. We are confirming your Pay Later loan with Azania Bank and will send you an SMS. Please don't place the order again.`);
    return { number: created.number, status: 'UNKNOWN' };
  }
  // Clear refusal (FAILED, or a definite bank error such as an expired token): nothing was booked.
  const reason = result?.status === 'FAILED' ? result.reason || 'Declined' : (err?.code ?? 'error');
  await failLoan(created.loanRowId, reason, 'system');
  await bankAudit('paylater.loan_request', brand, s.a, { order: created.number, outcome: `FAILED:${result ? 'bank' : reason}` }, created.loanRowId);
  for (const l of cart.lines) await addToCart(brand, l.productId, l.qty).catch(() => undefined);
  if (err?.code === 'token_invalid') throw new PayLaterError(PL_MESSAGES.session, 'session');
  // Fixed copy only (PENTEST AZ-05): the bank's reason stays in failureReason for staff.
  throw new PayLaterError(PL_MESSAGES.declined, 'declined');
}

// Shared transitions -------------------------------------------------------------------------

interface BankRefs {
  loanId: string;
  cbsReference: string;
  loanInterest: number | null;
  outstandingAmount: number | null;
}

/** PENDING/UNKNOWN → COMPLETED: settlement due in 24 h, loan + cash payments, order cleared for dispatch. */
export async function completeLoan(loanRowId: string, refs: BankRefs, actor: string) {
  const now = new Date();
  const l = await prisma.$transaction(async (tx) => {
    const row = await tx.advanceLoan.findUniqueOrThrow({ where: { id: loanRowId }, include: { order: true } });
    assertLoanTransition(row.status as LoanStatus, 'COMPLETED');
    const r = await tx.advanceLoan.updateMany({ where: { id: row.id, status: row.status }, data: { status: 'COMPLETED', loanId: refs.loanId, cbsReference: refs.cbsReference, loanInterest: refs.loanInterest, outstandingAmount: refs.outstandingAmount, completedAt: now, ...(actor !== 'system' ? { resolvedBy: actor } : {}) } });
    if (r.count !== 1) throw new Error('This loan changed meanwhile, reload and try again');
    await tx.loanSettlement.create({ data: { advanceLoanId: row.id, kind: 'LOAN', amount: row.amount, dueBy: settlementDueBy(now), batchDate: settlementBatchDate(now), status: 'AWAITING' } });
    await tx.payment.create({ data: { orderId: row.orderId, method: 'salary_advance', amount: row.amount, status: 'captured', reference: refs.cbsReference.slice(0, 80) } });
    if (row.cashAmount > 0) await tx.payment.create({ data: { orderId: row.orderId, method: 'cash', amount: row.cashAmount, status: 'pending' } });
    const o = await tx.order.updateMany({ where: { id: row.orderId, status: 'bank_review' }, data: { status: 'approved' } });
    if (o.count === 1) await tx.orderEvent.create({ data: { orderId: row.orderId, status: 'approved', note: `Azania Bank loan completed (${refs.loanId})${row.cashAmount > 0 ? `; ${fmtTZS(row.cashAmount)} cash due on delivery` : ''}`, actor } });
    await issueInvoice(tx, row.orderId, row.order.total, row.cashAmount > 0 ? 'issued' : 'paid');
    return row;
  });
  await emitTaskEvent(actor === 'system' ? { type: 'loan.completed', brand: l.brandKey, number: l.order.number, cash: l.cashAmount } : { type: 'loan.resolved', brand: l.brandKey, number: l.order.number, outcome: 'COMPLETED', cash: l.cashAmount }, actor);
  await notifyCustomer(
    l.order.contactPhone,
    `${brandName(l.brandKey)}: order ${l.order.number} confirmed. Azania Bank approved your Pay Later loan of ${fmtTZS(l.amount)} over ${l.tenorMonths} month(s)${refs.outstandingAmount ? `; total to repay Azania Bank ${fmtTZS(refs.outstandingAmount)}` : ''}.${l.cashAmount > 0 ? ` Please have ${fmtTZS(l.cashAmount)} in cash at delivery.` : ''}`,
  );
}

/** PENDING/UNKNOWN → FAILED: order rejected, stock back on the shelf. */
export async function failLoan(loanRowId: string, reason: string, actor: string) {
  const l = await prisma.$transaction(async (tx) => {
    const row = await tx.advanceLoan.findUniqueOrThrow({ where: { id: loanRowId }, include: { order: true } });
    assertLoanTransition(row.status as LoanStatus, 'FAILED');
    const r = await tx.advanceLoan.updateMany({ where: { id: row.id, status: row.status }, data: { status: 'FAILED', failureReason: reason.slice(0, 200), ...(actor !== 'system' ? { resolvedBy: actor } : {}) } });
    if (r.count !== 1) throw new Error('This loan changed meanwhile, reload and try again');
    const o = await tx.order.updateMany({ where: { id: row.orderId, status: 'bank_review' }, data: { status: 'rejected', reservedUntil: null } });
    if (o.count === 1) {
      await restock(tx, row.orderId);
      await tx.orderEvent.create({ data: { orderId: row.orderId, status: 'rejected', note: 'Pay Later not completed by Azania Bank', actor } });
    }
    return row;
  });
  if (actor !== 'system') {
    await emitTaskEvent({ type: 'loan.resolved', brand: l.brandKey, number: l.order.number, outcome: 'FAILED', cash: 0 }, actor);
    await emitTaskEvent({ type: 'order.status', brand: l.brandKey, number: l.order.number, from: 'bank_review', to: 'rejected' }, actor);
    await notifyCustomer(l.order.contactPhone, `${brandName(l.brandKey)}: Azania Bank could not complete the Pay Later loan for order ${l.order.number}. The order is cancelled; you can order again and pay another way.`);
  }
}

// Admin: resolve, settle, dispute, returns --------------------------------------------------

export async function loanForStaff(id: string, brands: string[]) {
  const l = await prisma.advanceLoan.findUnique({ where: { id }, include: { order: { select: { number: true, status: true, brandKey: true, contactPhone: true, total: true } }, settlements: true } });
  if (!l || !brands.includes(l.brandKey)) throw new Error('Loan not found');
  return l;
}

export async function resolveUnknownLoan(id: string, brands: string[], outcome: 'COMPLETED' | 'FAILED', data: { loanId?: string; cbsReference?: string; loanInterest?: number | null; outstandingAmount?: number | null; reason?: string }, actor: string) {
  const l = await loanForStaff(id, brands);
  if (l.status !== 'UNKNOWN' && l.status !== 'PENDING') throw new Error('Only loans that need a bank check can be resolved');
  if (outcome === 'COMPLETED') {
    if (!data.loanId || !data.cbsReference) throw new Error('Enter the loan ID and CBS reference from Azania Bank');
    await completeLoan(l.id, { loanId: data.loanId, cbsReference: data.cbsReference, loanInterest: data.loanInterest ?? null, outstandingAmount: data.outstandingAmount ?? null }, actor);
  } else {
    await failLoan(l.id, data.reason || 'Confirmed not booked by Azania Bank', actor);
  }
  return l;
}

/** Settle (or dispute, or reopen) ledger items. Reversal items settled → loan REVERSED. */
export async function setSettlementStatus(ids: string[], brands: string[], to: SettlementStatus, data: { ref?: string; settledAt?: Date; note?: string }, actor: string) {
  const rows = await prisma.loanSettlement.findMany({ where: { id: { in: ids } }, include: { loan: { include: { order: { select: { number: true } } } } } });
  const mine = rows.filter((r) => brands.includes(r.loan.brandKey) && r.status !== to && isSettlementStatus(r.status));
  if (!mine.length) throw new Error('Nothing to update');
  for (const r of mine) assertSettlementTransition(r.status as SettlementStatus, to);
  await prisma.$transaction(async (tx) => {
    for (const r of mine) {
      // Guarded on the status we read (PENTEST AZ-03): a concurrent second "mark settled" updates nothing.
      const u = await tx.loanSettlement.updateMany({
        where: { id: r.id, status: r.status },
        data: { status: to, ...(to === 'SETTLED' ? { settledAt: data.settledAt ?? new Date(), bankTransferRef: (data.ref ?? '').slice(0, 80), settledBy: actor } : {}), ...(data.note ? { note: data.note.slice(0, 300) } : {}) },
      });
      if (u.count !== 1) throw new Error('This settlement changed meanwhile, reload and try again');
      if (to === 'SETTLED' && r.kind === 'REVERSAL' && r.loan.status === 'REVERSAL_DUE') await tx.advanceLoan.updateMany({ where: { id: r.loan.id, status: 'REVERSAL_DUE' }, data: { status: 'REVERSED', reversedAt: new Date() } });
    }
  });
  for (const r of mine) {
    if (to !== 'SETTLED') continue;
    await emitTaskEvent({ type: r.kind === 'REVERSAL' ? 'loan.reversed' : 'settlement.settled', brand: r.loan.brandKey, number: r.loan.order.number }, actor);
  }
  return mine;
}

/** After delivery: the item came back (standard returns). The loan is owed back to Azania. */
export async function recordPayLaterReturn(id: string, brands: string[], note: string, actor: string) {
  const l = await loanForStaff(id, brands);
  const cashCollected = (await prisma.payment.count({ where: { orderId: l.orderId, method: 'cash', status: 'captured' } })) > 0;
  const out = cancellationOutcome({ orderStatus: l.order.status, loanStatus: l.status, cashCollected });
  if (!out.allowed || l.order.status !== 'delivered') throw new Error(out.allowed ? 'Use Cancel on the order before dispatch' : out.reason);
  if (out.loan !== 'reversal_due') throw new Error('This loan is not completed, nothing to reverse');
  await prisma.$transaction(async (tx) => {
    await markReversalDue(tx, l.id, `${out.note}${note ? ` ${note}` : ''}`, actor);
    await tx.orderEvent.create({ data: { orderId: l.orderId, status: 'delivered', note: `Returned: Azania loan reversal due${out.cash === 'refund' ? '; refund the cash part' : ''}`, actor } });
  });
  await emitTaskEvent({ type: 'loan.reversal', brand: l.brandKey, number: l.order.number, account: maskAccount(l.accountLast4), amount: l.amount }, actor);
  return { ...l, cashRefund: out.cash === 'refund' };
}

/** Sweep: open settlements past their 24 h due time become OVERDUE and open a Finance task. */
export async function markOverdueSettlements(now = new Date()): Promise<number> {
  const due = await prisma.loanSettlement.findMany({ where: { status: 'AWAITING', kind: 'LOAN', dueBy: { lt: now } }, include: { loan: { include: { order: { select: { number: true } } } } }, take: 500 });
  let n = 0;
  for (const s of due) {
    const r = await prisma.loanSettlement.updateMany({ where: { id: s.id, status: 'AWAITING' }, data: { status: 'OVERDUE' } });
    if (r.count !== 1) continue;
    n++;
    await emitTaskEvent({ type: 'settlement.overdue', brand: s.loan.brandKey, number: s.loan.order.number, loanId: s.loan.loanId ?? '', amount: s.amount });
  }
  if (n) await audit('system:cron', 'settlement.overdue', 'LoanSettlement', '', { count: n }).catch(() => undefined);
  return n;
}

/**
 * Pay Later through Azania Bank's Partner Advance API (Draft 1): pure rules shared by the checkout,
 * the admin settlement desk and the tests. Business rules marked DEFAULT are pending client / Azania
 * confirmation (see docs/integrations/AZANIA-ADVANCE.md, "Open questions").
 */
import { ADVANCE_TERMS, isAdvanceTerm } from './instalments';

// Tenor ----------------------------------------------------------------------------------

/** Client-confirmed: 1, 2 or 3 months only. */
export const LOAN_TENORS = ADVANCE_TERMS;
export type LoanTenor = (typeof LOAN_TENORS)[number];

export function isLoanTenor(n: unknown): n is LoanTenor {
  return typeof n === 'number' && isAdvanceTerm(n);
}

// Account and OTP --------------------------------------------------------------------------

/** Azania account numbers: 10–16 digits (spaces and dashes ignored). Returns digits or null. */
export function normaliseAccount(input: string): string | null {
  const d = String(input ?? '').replace(/[\s-]/g, '');
  return /^\d{10,16}$/.test(d) ? d : null;
}

/** "•••• 1234": the only form an account number is shown, logged or audited in. */
export function maskAccount(account: string): string {
  const d = String(account ?? '').replace(/\D/g, '');
  return d.length >= 4 ? `•••• ${d.slice(-4)}` : '••••';
}

export function isOtp(v: string): boolean {
  return /^\d{6}$/.test(String(v ?? ''));
}

/** Bank rules (spec): OTP valid 5 minutes, 5 attempts; verification token single use, 15 minutes. */
export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const TOKEN_TTL_SECONDS = 15 * 60;
/** DEFAULT: a new code can be requested 60 s after the previous one. */
export const OTP_RESEND_SECONDS = 60;

// Loan / cash split ------------------------------------------------------------------------

/** DEFAULT: smallest loan we request (TZS). Below this the customer pays another way. */
export const MIN_LOAN_AMOUNT = 10_000;

export type SplitError = 'limit_too_low' | 'below_min' | 'above_max' | 'not_whole';

export interface PaymentSplit {
  total: number;
  limit: number;
  /** Highest loan the customer may choose: min(limit, total), whole shillings. */
  maxLoan: number;
  loan: number;
  /** Paid in cash on delivery (or at showroom pickup). */
  cash: number;
}

/** Highest loan for a basket: the bank limit or the order total, whichever is lower. */
export function maxLoanAmount(total: number, limit: number): number {
  return Math.max(0, Math.floor(Math.min(total, limit)));
}

/**
 * Split an order between the Azania loan and cash. Without a chosen amount the loan covers as much
 * as allowed (client rule: loan up to the limit, the rest in cash).
 */
export function splitPayment(total: number, limit: number, chosen?: number): { ok: true; split: PaymentSplit } | { ok: false; error: SplitError; maxLoan: number } {
  const maxLoan = maxLoanAmount(total, limit);
  if (maxLoan < MIN_LOAN_AMOUNT) return { ok: false, error: 'limit_too_low', maxLoan };
  const loan = chosen === undefined ? maxLoan : chosen;
  if (!Number.isInteger(loan)) return { ok: false, error: 'not_whole', maxLoan };
  if (loan < MIN_LOAN_AMOUNT) return { ok: false, error: 'below_min', maxLoan };
  if (loan > maxLoan) return { ok: false, error: 'above_max', maxLoan };
  return { ok: true, split: { total, limit, maxLoan, loan, cash: total - loan } };
}

// Loan state machine -----------------------------------------------------------------------

/**
 * PENDING (row written before /loan-request) → COMPLETED | FAILED | UNKNOWN (no usable answer).
 * UNKNOWN → COMPLETED | FAILED (Finance checks with the bank). COMPLETED → REVERSAL_DUE (order
 * cancelled or returned) → REVERSED (netted from a settlement or refunded to Azania).
 */
export const LOAN_STATUSES = ['PENDING', 'COMPLETED', 'FAILED', 'UNKNOWN', 'REVERSAL_DUE', 'REVERSED'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

const LOAN_TRANSITIONS: Record<LoanStatus, LoanStatus[]> = {
  PENDING: ['COMPLETED', 'FAILED', 'UNKNOWN'],
  UNKNOWN: ['COMPLETED', 'FAILED'],
  COMPLETED: ['REVERSAL_DUE'],
  REVERSAL_DUE: ['REVERSED'],
  FAILED: [],
  REVERSED: [],
};

export function isLoanStatus(v: string): v is LoanStatus {
  return (LOAN_STATUSES as readonly string[]).includes(v);
}

export function canTransitionLoan(from: LoanStatus, to: LoanStatus): boolean {
  return LOAN_TRANSITIONS[from].includes(to);
}

export function assertLoanTransition(from: LoanStatus, to: LoanStatus): void {
  if (!canTransitionLoan(from, to)) throw new Error(`Pay Later loan cannot move from ${from} to ${to}`);
}

export const LOAN_STATUS_LABEL: Record<LoanStatus, string> = {
  PENDING: 'Sent to bank',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  UNKNOWN: 'Needs bank check',
  REVERSAL_DUE: 'Reversal due',
  REVERSED: 'Reversed',
};

// Settlement ledger ------------------------------------------------------------------------

/** Client-confirmed: Azania settles each completed loan to the merchant within 24 hours. */
export const SETTLEMENT_HOURS = 24;

export const SETTLEMENT_STATUSES = ['AWAITING', 'SETTLED', 'OVERDUE', 'DISPUTED'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];
/** LOAN: Azania owes us the loan amount. REVERSAL: we owe it back (negative amount), netted from a settlement. */
export type SettlementKind = 'LOAN' | 'REVERSAL';

const SETTLEMENT_TRANSITIONS: Record<SettlementStatus, SettlementStatus[]> = {
  AWAITING: ['SETTLED', 'OVERDUE', 'DISPUTED'],
  OVERDUE: ['SETTLED', 'DISPUTED'],
  DISPUTED: ['SETTLED', 'AWAITING'],
  SETTLED: [],
};

export function isSettlementStatus(v: string): v is SettlementStatus {
  return (SETTLEMENT_STATUSES as readonly string[]).includes(v);
}

export function canTransitionSettlement(from: SettlementStatus, to: SettlementStatus): boolean {
  return SETTLEMENT_TRANSITIONS[from].includes(to);
}

export function assertSettlementTransition(from: SettlementStatus, to: SettlementStatus): void {
  if (!canTransitionSettlement(from, to)) throw new Error(`Settlement cannot move from ${from} to ${to}`);
}

export const SETTLEMENT_STATUS_LABEL: Record<SettlementStatus, string> = { AWAITING: 'Awaiting', SETTLED: 'Settled', OVERDUE: 'Overdue', DISPUTED: 'Disputed' };

export function settlementDueBy(completedAt: Date): Date {
  return new Date(completedAt.getTime() + SETTLEMENT_HOURS * 3_600_000);
}

/** Overdue: still open (awaiting) after the due time. Settled and disputed items are never overdue. */
export function isSettlementOverdue(s: { status: string; dueBy: Date }, now = new Date()): boolean {
  return (s.status === 'AWAITING' || s.status === 'OVERDUE') && s.dueBy.getTime() < now.getTime();
}

const EAT_OFFSET_MS = 3 * 3_600_000; // Africa/Dar_es_Salaam is UTC+3 all year (no daylight saving).

/** Calendar date in Dar es Salaam, "YYYY-MM-DD". */
export function darDate(d: Date): string {
  return new Date(d.getTime() + EAT_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Settlement batch day for a completed loan: its Dar es Salaam date, with Saturday and Sunday rolled
 * to the following Monday. DEFAULT (public holidays are not rolled; confirm with Azania).
 */
export function settlementBatchDate(completedAt: Date): string {
  const local = new Date(completedAt.getTime() + EAT_OFFSET_MS);
  const dow = local.getUTCDay();
  const add = dow === 6 ? 2 : dow === 0 ? 1 : 0;
  return new Date(local.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

/** "Mon 1 Dec" for a batch date. */
export function batchLabel(batchDate: string): string {
  const d = new Date(`${batchDate}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
}

export interface LedgerItem {
  kind: SettlementKind;
  amount: number;
  status: string;
}

/** Totals for a batch: loans owed by Azania, reversals we owe back, and the net expected transfer. */
export function netSettlement(items: LedgerItem[]): { loans: number; reversals: number; net: number; open: number } {
  const loans = items.filter((i) => i.kind === 'LOAN').reduce((a, i) => a + i.amount, 0);
  const reversals = items.filter((i) => i.kind === 'REVERSAL').reduce((a, i) => a + Math.abs(i.amount), 0);
  const open = items.filter((i) => i.status !== 'SETTLED').reduce((a, i) => a + (i.kind === 'LOAN' ? i.amount : -Math.abs(i.amount)), 0);
  return { loans, reversals, net: loans - reversals, open };
}

// Cancellation policy (DRAFT DEFAULT, pending client / Azania confirmation) ------------------

export const CANCELLATION_POLICY_DRAFT = [
  'Before dispatch: you can cancel. The cash part is not collected and the Azania Bank loan is reversed.',
  'After delivery: our standard returns apply. Once the item is back with us, the loan is reversed the same way.',
  'How interest is treated on a reversed loan is set by Azania Bank.',
] as const;

export type CancelOutcome =
  | { allowed: false; reason: string }
  | { allowed: true; loan: 'none' | 'reversal_due'; cash: 'not_collected' | 'refund'; note: string };

const BEFORE_DISPATCH = ['placed', 'confirmed', 'bank_review', 'approved', 'packed'];

/**
 * What cancelling (before dispatch) or a return (after delivery) means for the loan and the cash part.
 * A loan whose outcome is not known yet must be resolved first, so we never reverse a loan that
 * was not made (or forget one that was).
 */
export function cancellationOutcome(o: { orderStatus: string; loanStatus: string | null; cashCollected: boolean }): CancelOutcome {
  if (o.loanStatus === 'PENDING' || o.loanStatus === 'UNKNOWN') return { allowed: false, reason: 'Resolve the Azania Bank check for this order first (Azania settlements page).' };
  const loan = o.loanStatus === 'COMPLETED' ? 'reversal_due' : 'none';
  const cash = o.cashCollected ? 'refund' : 'not_collected';
  if (BEFORE_DISPATCH.includes(o.orderStatus)) {
    return { allowed: true, loan, cash, note: loan === 'reversal_due' ? 'Cancelled before dispatch: Azania loan reversal due (netted from the next settlement or refunded to Azania).' : 'Cancelled before dispatch.' };
  }
  if (o.orderStatus === 'delivered') {
    return { allowed: true, loan, cash, note: loan === 'reversal_due' ? 'Returned after delivery: Azania loan reversal due once the item is received back.' : 'Returned after delivery.' };
  }
  return { allowed: false, reason: o.orderStatus === 'out_for_delivery' ? 'The order is on its way. Record a return after delivery instead.' : 'This order can no longer be cancelled.' };
}

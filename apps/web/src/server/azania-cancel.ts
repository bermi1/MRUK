import 'server-only';
import { prisma, type Prisma } from '@bt/db';
import { assertLoanTransition, cancellationOutcome, maskAccount, settlementBatchDate, settlementDueBy, type LoanStatus } from '@bt/core';

/**
 * Pay Later cancellation policy (DRAFT DEFAULT, pending client / Azania confirmation), used by the order
 * desk's cancel (orders.ts) and the settlement desk. Kept free of orders.ts imports (no import cycle).
 */

/** Cancelled before dispatch or returned after delivery: the completed loan is owed back to Azania. */
export async function markReversalDue(tx: Prisma.TransactionClient, loanRowId: string, note: string, actor: string) {
  const row = await tx.advanceLoan.findUniqueOrThrow({ where: { id: loanRowId } });
  assertLoanTransition(row.status as LoanStatus, 'REVERSAL_DUE');
  const now = new Date();
  await tx.advanceLoan.update({ where: { id: row.id }, data: { status: 'REVERSAL_DUE', reversalDueAt: now, reversalNote: note.slice(0, 300), resolvedBy: actor } });
  // DEFAULT: the reversal is netted from the next settlement batch (or refunded to Azania), due like a loan.
  await tx.loanSettlement.create({ data: { advanceLoanId: row.id, kind: 'REVERSAL', amount: -row.amount, dueBy: settlementDueBy(now), batchDate: settlementBatchDate(now), status: 'AWAITING', note: note.slice(0, 300) } });
  return row;
}

/**
 * Cancellation policy (DRAFT) applied to a Pay Later order being cancelled by staff. Called inside
 * transitionOrder's transaction; returns the follow-up task event to emit after it commits.
 */
export async function applyPayLaterCancel(tx: Prisma.TransactionClient, order: { id: string; number: string; brandKey: string; status: string }, actor: string) {
  const l = await tx.advanceLoan.findUnique({ where: { orderId: order.id } });
  if (!l) return null;
  const cashCollected = (await tx.payment.count({ where: { orderId: order.id, method: 'cash', status: 'captured' } })) > 0;
  const out = cancellationOutcome({ orderStatus: order.status, loanStatus: l.status, cashCollected });
  if (!out.allowed) throw new Error(out.reason);
  if (out.loan !== 'reversal_due') return null;
  await markReversalDue(tx, l.id, out.note, actor);
  return { type: 'loan.reversal' as const, brand: order.brandKey, number: order.number, account: maskAccount(l.accountLast4), amount: l.amount };
}

/** Whether a staff status change is allowed for a Pay Later order (bank outcome decides approve/reject). */
export async function assertPayLaterTransition(orderId: string, to: string) {
  const l = await prisma.advanceLoan.findUnique({ where: { orderId }, select: { status: true } });
  if (!l) return false;
  if (to === 'approved' || to === 'rejected') throw new Error('Resolve Pay Later bank checks on the Azania settlements page');
  return true;
}


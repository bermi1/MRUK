import { describe, expect, it } from 'vitest';
import {
  ADVANCE_TERMS,
  assertLoanTransition,
  assertSettlementTransition,
  batchLabel,
  canTransitionLoan,
  canTransitionSettlement,
  cancellationOutcome,
  darDate,
  isLoanStatus,
  isLoanTenor,
  isOtp,
  isSettlementOverdue,
  isSettlementStatus,
  LOAN_STATUS_LABEL,
  maskAccount,
  maxLoanAmount,
  MIN_LOAN_AMOUNT,
  netSettlement,
  normaliseAccount,
  routeEvent,
  settlementBatchDate,
  settlementDueBy,
  splitPayment,
} from '../src';

describe('Pay Later tenor', () => {
  it('offers 1, 2 or 3 months only', () => {
    expect([...ADVANCE_TERMS]).toEqual([1, 2, 3]);
    expect(isLoanTenor(1)).toBe(true);
    expect(isLoanTenor(3)).toBe(true);
    expect(isLoanTenor(6)).toBe(false);
    expect(isLoanTenor(12)).toBe(false);
    expect(isLoanTenor('3')).toBe(false);
  });
});

describe('account and OTP', () => {
  it('accepts 10–16 digit accounts and masks them', () => {
    expect(normaliseAccount('0210 0005 81234')).toBe('0210000581234');
    expect(normaliseAccount('021-000-0581')).toBe('0210000581');
    expect(normaliseAccount('123456789')).toBeNull();
    expect(normaliseAccount('12345678901234567')).toBeNull();
    expect(normaliseAccount('02100005812a4')).toBeNull();
    expect(maskAccount('0210000581234')).toBe('•••• 1234');
    expect(maskAccount('12')).toBe('••••');
  });
  it('OTP is six digits', () => {
    expect(isOtp('123456')).toBe(true);
    expect(isOtp('12345')).toBe(false);
    expect(isOtp('12345a')).toBe(false);
  });
});

describe('loan / cash split', () => {
  it('covers the whole order when it fits the limit', () => {
    expect(splitPayment(120_000, 150_000)).toEqual({ ok: true, split: { total: 120_000, limit: 150_000, maxLoan: 120_000, loan: 120_000, cash: 0 } });
  });
  it('loan up to the limit, the rest in cash', () => {
    const r = splitPayment(280_000, 150_000);
    expect(r.ok && r.split).toMatchObject({ loan: 150_000, cash: 130_000, maxLoan: 150_000 });
  });
  it('the customer may choose a lower loan', () => {
    const r = splitPayment(280_000, 150_000, 50_000);
    expect(r.ok && r.split).toMatchObject({ loan: 50_000, cash: 230_000 });
  });
  it('rejects amounts outside the range', () => {
    expect(splitPayment(280_000, 150_000, 150_001)).toEqual({ ok: false, error: 'above_max', maxLoan: 150_000 });
    expect(splitPayment(280_000, 150_000, MIN_LOAN_AMOUNT - 1)).toMatchObject({ ok: false, error: 'below_min' });
    expect(splitPayment(280_000, 150_000, 20_000.5)).toMatchObject({ ok: false, error: 'not_whole' });
    expect(splitPayment(280_000, 5_000)).toMatchObject({ ok: false, error: 'limit_too_low' });
    expect(splitPayment(8_000, 150_000)).toMatchObject({ ok: false, error: 'limit_too_low' });
  });
  it('max loan is whole shillings', () => {
    expect(maxLoanAmount(200_000, 150_000.75)).toBe(150_000);
    expect(maxLoanAmount(-1, 10)).toBe(0);
  });
});

describe('loan state machine', () => {
  it('follows PENDING → COMPLETED | FAILED | UNKNOWN', () => {
    expect(canTransitionLoan('PENDING', 'COMPLETED')).toBe(true);
    expect(canTransitionLoan('PENDING', 'UNKNOWN')).toBe(true);
    expect(canTransitionLoan('UNKNOWN', 'FAILED')).toBe(true);
    expect(canTransitionLoan('COMPLETED', 'REVERSAL_DUE')).toBe(true);
    expect(canTransitionLoan('REVERSAL_DUE', 'REVERSED')).toBe(true);
    expect(canTransitionLoan('FAILED', 'COMPLETED')).toBe(false);
    expect(canTransitionLoan('COMPLETED', 'FAILED')).toBe(false);
    expect(() => assertLoanTransition('REVERSED', 'COMPLETED')).toThrow(/REVERSED to COMPLETED/);
    expect(() => assertLoanTransition('PENDING', 'COMPLETED')).not.toThrow();
    expect(isLoanStatus('UNKNOWN')).toBe(true);
    expect(isLoanStatus('APPROVED')).toBe(false);
    expect(LOAN_STATUS_LABEL.UNKNOWN).toBe('Needs bank check');
  });
});

describe('settlement ledger', () => {
  const done = new Date('2026-12-01T09:30:00Z'); // Tue 1 Dec, 12:30 in Dar es Salaam
  it('is due 24 hours after the loan completed', () => {
    expect(settlementDueBy(done).toISOString()).toBe('2026-12-02T09:30:00.000Z');
  });
  it('is overdue only while open and past due', () => {
    const dueBy = settlementDueBy(done);
    expect(isSettlementOverdue({ status: 'AWAITING', dueBy }, new Date('2026-12-02T09:29:00Z'))).toBe(false);
    expect(isSettlementOverdue({ status: 'AWAITING', dueBy }, new Date('2026-12-02T09:31:00Z'))).toBe(true);
    expect(isSettlementOverdue({ status: 'OVERDUE', dueBy }, new Date('2026-12-03T00:00:00Z'))).toBe(true);
    expect(isSettlementOverdue({ status: 'SETTLED', dueBy }, new Date('2026-12-03T00:00:00Z'))).toBe(false);
    expect(isSettlementOverdue({ status: 'DISPUTED', dueBy }, new Date('2026-12-03T00:00:00Z'))).toBe(false);
  });
  it('batches by Dar es Salaam day, weekends roll to Monday', () => {
    expect(darDate(new Date('2026-11-30T22:00:00Z'))).toBe('2026-12-01'); // 01:00 EAT
    expect(settlementBatchDate(new Date('2026-12-01T09:00:00Z'))).toBe('2026-12-01');
    expect(settlementBatchDate(new Date('2026-12-05T09:00:00Z'))).toBe('2026-12-07'); // Saturday
    expect(settlementBatchDate(new Date('2026-12-06T09:00:00Z'))).toBe('2026-12-07'); // Sunday
    expect(batchLabel('2026-11-30')).toBe('Mon 30 Nov');
  });
  it('nets reversals against loans', () => {
    expect(
      netSettlement([
        { kind: 'LOAN', amount: 150_000, status: 'AWAITING' },
        { kind: 'LOAN', amount: 100_000, status: 'SETTLED' },
        { kind: 'REVERSAL', amount: -50_000, status: 'AWAITING' },
      ]),
    ).toEqual({ loans: 250_000, reversals: 50_000, net: 200_000, open: 100_000 });
  });
  it('has guarded transitions', () => {
    expect(canTransitionSettlement('AWAITING', 'SETTLED')).toBe(true);
    expect(canTransitionSettlement('OVERDUE', 'SETTLED')).toBe(true);
    expect(canTransitionSettlement('DISPUTED', 'AWAITING')).toBe(true);
    expect(canTransitionSettlement('SETTLED', 'DISPUTED')).toBe(false);
    expect(() => assertSettlementTransition('SETTLED', 'AWAITING')).toThrow();
    expect(() => assertSettlementTransition('AWAITING', 'DISPUTED')).not.toThrow();
    expect(isSettlementStatus('OVERDUE')).toBe(true);
    expect(isSettlementStatus('PAID')).toBe(false);
  });
});

describe('cancellation policy (draft default)', () => {
  it('before dispatch: loan reversal due, cash not collected', () => {
    expect(cancellationOutcome({ orderStatus: 'approved', loanStatus: 'COMPLETED', cashCollected: false })).toMatchObject({ allowed: true, loan: 'reversal_due', cash: 'not_collected' });
    expect(cancellationOutcome({ orderStatus: 'packed', loanStatus: null, cashCollected: false })).toMatchObject({ allowed: true, loan: 'none' });
  });
  it('after delivery: return with reversal and cash refund', () => {
    expect(cancellationOutcome({ orderStatus: 'delivered', loanStatus: 'COMPLETED', cashCollected: true })).toMatchObject({ allowed: true, loan: 'reversal_due', cash: 'refund' });
    expect(cancellationOutcome({ orderStatus: 'delivered', loanStatus: 'FAILED', cashCollected: false })).toMatchObject({ allowed: true, loan: 'none', note: 'Returned after delivery.' });
  });
  it('blocks while the bank outcome is unknown, and in transit', () => {
    expect(cancellationOutcome({ orderStatus: 'bank_review', loanStatus: 'UNKNOWN', cashCollected: false }).allowed).toBe(false);
    expect(cancellationOutcome({ orderStatus: 'bank_review', loanStatus: 'PENDING', cashCollected: false }).allowed).toBe(false);
    expect(cancellationOutcome({ orderStatus: 'out_for_delivery', loanStatus: 'COMPLETED', cashCollected: false })).toMatchObject({ allowed: false, reason: expect.stringMatching(/on its way/) });
    expect(cancellationOutcome({ orderStatus: 'cancelled', loanStatus: 'COMPLETED', cashCollected: false })).toMatchObject({ allowed: false, reason: expect.stringMatching(/no longer/) });
  });
});

describe('Pay Later task routing', () => {
  it('completed loan goes to the warehouse with a cash reminder but no money figure', () => {
    const r = routeEvent({ type: 'loan.completed', brand: 'mruk', number: 'MU-1', cash: 130_000 });
    expect(r.open[0]).toMatchObject({ kind: 'order.pack', role: 'warehouse' });
    expect(r.open[0]!.detail).toContain('cash balance');
    // Warehouse staff have no finance permission: the amount is on the order, not in the task text.
    expect(r.open[0]!.detail).not.toContain('130,000');
    expect(routeEvent({ type: 'loan.completed', brand: 'mruk', number: 'MU-1', cash: 0 }).open[0]!.detail).not.toContain('cash');
  });
  it('unknown loan opens an urgent Finance check; resolving closes it', () => {
    const r = routeEvent({ type: 'loan.unknown', brand: 'skywood', number: 'SW-1', account: '•••• 1234' });
    expect(r.open[0]).toMatchObject({ kind: 'loan.unknown', role: 'finance', priority: 'urgent', href: '/admin/settlements' });
    expect(r.open[0]!.detail).toContain('•••• 1234');
    const ok = routeEvent({ type: 'loan.resolved', brand: 'skywood', number: 'SW-1', outcome: 'COMPLETED', cash: 0 });
    expect(ok.close[0]!.kinds).toEqual(['loan.unknown']);
    expect(ok.open).toHaveLength(1);
    expect(routeEvent({ type: 'loan.resolved', brand: 'skywood', number: 'SW-1', outcome: 'FAILED', cash: 0 }).open).toHaveLength(0);
  });
  it('reversals and overdue settlements go to Finance', () => {
    expect(routeEvent({ type: 'loan.reversal', brand: 'mruk', number: 'MU-2', account: '•••• 1', amount: 50_000 }).open[0]).toMatchObject({ kind: 'loan.reversal', role: 'finance' });
    expect(routeEvent({ type: 'loan.reversed', brand: 'mruk', number: 'MU-2' }).close[0]!.kinds).toEqual(['loan.reversal']);
    expect(routeEvent({ type: 'settlement.overdue', brand: 'mruk', number: 'MU-3', loanId: 'L1', amount: 9 }).open[0]).toMatchObject({ kind: 'settlement.overdue', key: 'order:MU-3:settlement-overdue' });
    expect(routeEvent({ type: 'settlement.settled', brand: 'mruk', number: 'MU-3' }).close[0]!.kinds).toEqual(['settlement.overdue']);
  });
});

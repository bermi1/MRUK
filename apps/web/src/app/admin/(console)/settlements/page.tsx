import Link from 'next/link';
import { prisma } from '@bt/db';
import { batchLabel, darDate, fmtDateTime, fmtTZS, isSettlementOverdue, LOAN_STATUS_LABEL, maskAccount, netSettlement, SETTLEMENT_STATUS_LABEL, type LoanStatus, type SettlementKind, type SettlementStatus } from '@bt/core';
import { disputeItemAction, recordReturnAction, resolveLoanAction, settleBatchAction, settleItemAction } from '@/app/actions/admin';
import { AForm } from '@/components/admin/AForm';
import { BrandChip, Forbidden, Pill } from '@/components/admin/ui';
import { adminFilters } from '@/server/admin/context';
import { requireStaff } from '@/server/auth';

export const metadata = { title: 'Azania settlements' };

const PILL: Record<string, string> = { AWAITING: 'pill-blue', SETTLED: 'pill-green', OVERDUE: 'pill-red', DISPUTED: 'pill-amber' };

/**
 * Finance: Azania Bank settles each completed Pay Later loan within 24 hours. Completed loans are grouped
 * by Dar es Salaam business day; reversals (cancelled or returned orders) are netted in the same ledger.
 */
export default async function SettlementsPage() {
  const ctx = await requireStaff();
  if (!ctx.can('advance')) return <Forbidden what="Azania settlements" />;
  const f = await adminFilters(ctx);
  const write = ctx.can('advance.write');
  const now = new Date();
  const since = new Date(now.getTime() - 21 * 86_400_000);
  const [items, unknown, returnable] = await Promise.all([
    prisma.loanSettlement.findMany({
      where: { loan: { brandKey: { in: f.brands } }, OR: [{ status: { not: 'SETTLED' } }, { createdAt: { gte: since } }] },
      include: { loan: { include: { order: { select: { number: true, status: true } } } } },
      orderBy: [{ batchDate: 'desc' }, { createdAt: 'asc' }],
      take: 500,
    }),
    prisma.advanceLoan.findMany({ where: { brandKey: { in: f.brands }, OR: [{ status: 'UNKNOWN' }, { status: 'PENDING', requestedAt: { lt: new Date(now.getTime() - 2 * 60_000) } }] }, include: { order: { select: { number: true } } }, orderBy: { requestedAt: 'asc' } }),
    prisma.advanceLoan.findMany({ where: { brandKey: { in: f.brands }, status: 'COMPLETED', order: { status: 'delivered' } }, include: { order: { select: { number: true } } }, orderBy: { completedAt: 'desc' }, take: 50 }),
  ]);
  const batches = [...new Set(items.map((i) => i.batchDate))].map((day) => {
    const rows = items.filter((i) => i.batchDate === day);
    const loans = rows.filter((r) => r.kind === 'LOAN');
    const t = netSettlement(rows.map((r) => ({ kind: r.kind as SettlementKind, amount: r.amount, status: r.status })));
    const dueBy = loans.reduce<Date | null>((a, r) => (!a || r.dueBy > a ? r.dueBy : a), null);
    return { day, rows, loans, t, dueBy, open: rows.some((r) => r.status === 'AWAITING' || r.status === 'OVERDUE') };
  });
  const awaiting = items.filter((i) => i.kind === 'LOAN' && i.status !== 'SETTLED').reduce((a, i) => a + i.amount, 0);
  const overdue = items.filter((i) => i.kind === 'LOAN' && isSettlementOverdue(i, now)).length;
  const reversals = items.filter((i) => i.kind === 'REVERSAL');
  const today = darDate(now);

  return (
    <div className="ad-stack s16" data-testid="settlements-page">
      <section className="ad-card">
        <div className="ad-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="ad-h">Azania settlements</h2>
            <div className="ad-muted2" style={{ fontSize: 13 }}>
              Azania Bank settles each completed Pay Later loan within 24 hours. Reversals (cancelled or returned orders) are netted. Cancellation policy is a draft pending client and Azania confirmation.
            </div>
          </div>
          <Link className="ad-btn line sm" href="/api/admin/settlements/csv" prefetch={false} data-testid="settlements-csv">
            Export CSV (60 days)
          </Link>
        </div>
        <div className="ad-row" style={{ gap: 24, marginTop: 12, flexWrap: 'wrap', fontSize: 14 }}>
          <span>
            Awaiting from Azania: <b data-testid="settle-awaiting">{fmtTZS(awaiting)}</b>
          </span>
          <span style={{ color: overdue ? 'var(--ad-red, #B42318)' : undefined }}>
            Overdue: <b data-testid="settle-overdue">{overdue}</b>
          </span>
          <span>
            Reversals open: <b>{reversals.filter((r) => r.status !== 'SETTLED').length}</b>
          </span>
          <span>
            Need bank check: <b>{unknown.length}</b>
          </span>
        </div>
      </section>

      {unknown.length > 0 && (
        <section className="ad-card" data-testid="unknown-loans">
          <h3 className="ad-h">Needs bank check</h3>
          <div className="ad-muted2" style={{ fontSize: 13 }}>
            No clear answer from Azania Bank. Confirm with the bank whether the loan was booked; never ask the customer to try again.
          </div>
          {unknown.map((l) => (
            <div key={l.id} className="ad-card tight" style={{ marginTop: 10 }} data-testid={`unknown-${l.order.number}`}>
              <div className="ad-row" style={{ gap: 10, flexWrap: 'wrap', fontSize: 14 }}>
                <Link href={`/admin/orders?o=${l.order.number}`} className="mono">
                  {l.order.number}
                </Link>
                <BrandChip brand={l.brandKey} />
                <span className="mono">{maskAccount(l.accountLast4)}</span>
                <span>{fmtTZS(l.amount)} · {l.tenorMonths} mo</span>
                <span className="ad-muted2">{fmtDateTime(l.requestedAt)}</span>
                <Pill cls="pill-amber">{LOAN_STATUS_LABEL[l.status as LoanStatus]}</Pill>
              </div>
              {write && (
                <div className="ad-row" style={{ gap: 18, flexWrap: 'wrap', alignItems: 'flex-start', marginTop: 8 }}>
                  <AForm action={resolveLoanAction.bind(null, l.id)} submit="Booked by Azania" label={`Record loan for ${l.order.number} as booked`} inline>
                    <input type="hidden" name="outcome" value="COMPLETED" />
                    <input className="ad-input" name="loanId" placeholder="Loan ID" aria-label="Loan ID" required style={{ width: 130 }} />
                    <input className="ad-input" name="cbsReference" placeholder="CBS reference" aria-label="CBS reference" required style={{ width: 150 }} />
                    <input className="ad-input" name="loanInterest" placeholder="Interest (opt.)" aria-label="Interest" style={{ width: 120 }} />
                    <input className="ad-input" name="outstandingAmount" placeholder="Outstanding (opt.)" aria-label="Outstanding amount" style={{ width: 140 }} />
                  </AForm>
                  <AForm action={resolveLoanAction.bind(null, l.id)} submit="Not booked" submitClass="ad-btn line" label={`Record loan for ${l.order.number} as not booked`} inline>
                    <input type="hidden" name="outcome" value="FAILED" />
                    <input className="ad-input" name="reason" placeholder="What the bank said" aria-label="Reason" required style={{ width: 180 }} />
                  </AForm>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {!batches.length && <section className="ad-card ad-empty">No Pay Later loans to settle yet.</section>}
      {batches.map((b) => (
        <section key={b.day} className="ad-card" data-testid={`batch-${b.day}`}>
          <div className="ad-between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <h3 className="ad-h" style={{ fontSize: 16 }}>
              {batchLabel(b.day)}
              {b.day === today ? ' (today)' : ''}: {b.loans.length} loan{b.loans.length === 1 ? '' : 's'} · {fmtTZS(b.t.loans)}
              {b.t.reversals ? ` − reversals ${fmtTZS(b.t.reversals)} = net ${fmtTZS(b.t.net)}` : ''}
              {b.dueBy ? ` · due by ${fmtDateTime(b.dueBy)}` : ''}
            </h3>
            <span className="ad-row" style={{ gap: 8 }}>
              <a className="ad-btn line sm" href={`/api/admin/settlements/csv?date=${b.day}`}>
                CSV
              </a>
            </span>
          </div>
          {write && b.open && (
            <AForm action={settleBatchAction.bind(null, b.day)} submit="Mark batch settled" label={`Mark batch ${b.day} settled`} inline>
              <input className="ad-input" name="ref" placeholder="Bank transfer ref" aria-label="Bank transfer reference" required style={{ width: 170 }} data-testid={`batch-ref-${b.day}`} />
              <input className="ad-input" type="date" name="date" defaultValue={today} aria-label="Date received" required style={{ width: 160 }} />
            </AForm>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table className="ad-table" style={{ marginTop: 10, fontSize: 13.5 }}>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Brand</th>
                  <th>Account</th>
                  <th>Loan ID</th>
                  <th>CBS ref</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Due</th>
                  <th>Status</th>
                  {write && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r) => {
                  const late = r.kind === 'LOAN' && isSettlementOverdue(r, now);
                  const status = (late ? 'OVERDUE' : r.status) as SettlementStatus;
                  return (
                    <tr key={r.id} data-testid={`settle-row-${r.loan.order.number}-${r.kind}`} style={late ? { background: '#FEF3F2' } : undefined}>
                      <td className="mono">
                        <Link href={`/admin/orders?o=${r.loan.order.number}`}>{r.loan.order.number}</Link>
                        {r.kind === 'REVERSAL' && <div className="ad-muted2" style={{ fontSize: 12 }}>Reversal</div>}
                      </td>
                      <td>
                        <BrandChip brand={r.loan.brandKey} />
                      </td>
                      <td className="mono">{maskAccount(r.loan.accountLast4)}</td>
                      <td className="mono">{r.loan.loanId}</td>
                      <td className="mono">{r.loan.cbsReference}</td>
                      <td style={{ textAlign: 'right', color: r.amount < 0 ? '#B42318' : undefined }}>{fmtTZS(r.amount)}</td>
                      <td>{fmtDateTime(r.dueBy)}</td>
                      <td>
                        <Pill cls={PILL[status] ?? 'pill-grey'}>{SETTLEMENT_STATUS_LABEL[status] ?? status}</Pill>
                        {r.bankTransferRef && <div className="ad-muted2 mono" style={{ fontSize: 12 }}>{r.bankTransferRef}</div>}
                      </td>
                      {write && (
                        <td>
                          {r.status !== 'SETTLED' && (
                            <div className="ad-stack s8">
                              <AForm action={settleItemAction.bind(null, r.id)} submit={r.kind === 'REVERSAL' ? 'Reversed' : 'Settled'} submitClass="ad-btn sm" label={`Settle ${r.loan.order.number}`} inline>
                                <input className="ad-input" name="ref" placeholder={r.kind === 'REVERSAL' ? 'Netted / refund ref' : 'Transfer ref'} aria-label="Reference" required style={{ width: 130, minHeight: 34 }} />
                              </AForm>
                              {r.status !== 'DISPUTED' && r.kind === 'LOAN' && (
                                <AForm action={disputeItemAction.bind(null, r.id)} submit="Dispute" submitClass="ad-btn line sm" label={`Dispute ${r.loan.order.number}`} inline>
                                  <input className="ad-input" name="note" placeholder="Why" aria-label="Dispute note" required style={{ width: 130, minHeight: 34 }} />
                                </AForm>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {write && returnable.length > 0 && (
        <section className="ad-card">
          <h3 className="ad-h">Returns after delivery</h3>
          <div className="ad-muted2" style={{ fontSize: 13 }}>
            When a delivered Pay Later order comes back (standard returns), record it here: the loan becomes reversal due. Before dispatch, cancel the order on the Orders page instead.
          </div>
          {returnable.map((l) => (
            <div key={l.id} className="ad-row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 8, fontSize: 14 }}>
              <span className="mono">{l.order.number}</span>
              <span>{fmtTZS(l.amount)}</span>
              <AForm action={recordReturnAction.bind(null, l.id)} submit="Record return" submitClass="ad-btn line sm" label={`Record return for ${l.order.number}`} inline confirm="Record this return? The Azania loan becomes reversal due.">
                <input className="ad-input" name="note" placeholder="Note (optional)" aria-label="Return note" style={{ width: 160, minHeight: 34 }} />
              </AForm>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

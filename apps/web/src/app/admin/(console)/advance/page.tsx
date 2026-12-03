import Link from 'next/link';
import { redirect } from 'next/navigation';
import { prisma } from '@bt/db';
import { fmtDate, fmtTZS } from '@bt/core';
import { bankDecisionAction } from '@/app/actions/admin';
import { ActBtn } from '@/components/admin/ActBtn';
import { AdvancePill, BrandChip, Forbidden } from '@/components/admin/ui';
import { adminFilters, orderWhere } from '@/server/admin/context';
import { requireStaff } from '@/server/auth';

export const metadata = { title: 'Salary Advance history' };

/**
 * The earlier Salary Advance flow (application reviewed by Azania, instalments) is replaced by Pay Later
 * (Azania Partner Advance: instant loan, 1–3 months, cash remainder). This page only keeps the earlier
 * applications readable, without personal data and without approve/decline: Azania Bank decides.
 * With no earlier applications it sends staff to the Pay Later loans view.
 */
export default async function AdvanceHistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff();
  if (!ctx.can('advance')) return <Forbidden what="Salary Advance history" />;
  const f = await adminFilters(ctx);
  const where = { order: orderWhere(f) };
  const total = await prisma.salaryAdvanceApplication.count({ where });
  if (!total) redirect(ctx.can('loans') ? '/admin/loans' : '/admin/settlements');
  const page = Math.max(1, Math.min(200, Number((await searchParams).page) || 1));
  const rows = await prisma.salaryAdvanceApplication.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * 50,
    take: 50,
    select: { id: true, status: true, termMonths: true, total: true, bankReference: true, decisionNote: true, createdAt: true, order: { select: { number: true, brandKey: true } }, contract: { select: { number: true } } },
  });
  const write = ctx.can('advance.write');

  return (
    <section className="ad-card" data-testid="advance-history">
      <div className="ad-between">
        <div>
          <h2 className="ad-h">Salary Advance history</h2>
          <p className="ad-sub">
            {total} earlier application{total === 1 ? '' : 's'}, read only. Pay Later now books the loan instantly with Azania Bank: see{' '}
            {ctx.can('loans') ? <Link href="/admin/loans">Pay Later loans</Link> : 'Pay Later loans'} and <Link href="/admin/settlements">Azania settlements</Link>.
          </p>
        </div>
      </div>
      <div className="ad-scroll">
        <table className="ad-table cards" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Order</th>
              <th>Applied</th>
              <th className="hide-sm">Plan</th>
              <th>Azania Bank</th>
              <th className="r">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="ca">
                  <Link href={`/admin/orders?o=${a.order.number}`} className="num">
                    {a.order.number}
                  </Link>{' '}
                  <BrandChip brand={a.order.brandKey} />
                  {a.contract && (
                    <div>
                      <a className="ad-wlink" href={`/api/admin/contracts/${a.contract.number}`} target="_blank" rel="noopener">
                        Contract {a.contract.number}
                      </a>
                    </div>
                  )}
                </td>
                <td className="ad-muted2">{fmtDate(a.createdAt)}</td>
                <td className="ad-muted2 hide-sm">{a.termMonths} months</td>
                <td className="cd">
                  <AdvancePill status={a.status} />
                  {(a.bankReference || a.decisionNote) && (
                    <div className="ad-muted2" style={{ fontSize: 12 }}>
                      {[a.bankReference, a.decisionNote].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  {/* Azania app orders still waiting: ask the bank (staff never decide). */}
                  {write && a.status === 'submitted' && (
                    <ActBtn action={bankDecisionAction.bind(null, a.id)} className="ad-btn line sm" showOk>
                      Ask Azania Bank for the decision
                    </ActBtn>
                  )}
                </td>
                <td className="r cb">{fmtTZS(a.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total > 50 && (
        <div className="ad-row" style={{ marginTop: 12 }}>
          {page > 1 && (
            <Link className="ad-btn line sm" href={`/admin/advance?page=${page - 1}`}>
              Previous
            </Link>
          )}
          {page * 50 < total && (
            <Link className="ad-btn line sm" href={`/admin/advance?page=${page + 1}`}>
              Next
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

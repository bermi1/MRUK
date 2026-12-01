import Link from 'next/link';
import { fmtDate, fmtDateTime, fmtTZS, fmtTZSCompact, LOAN_STATUS_LABEL, SETTLEMENT_STATUS_LABEL, type LoanStatus, type SettlementStatus } from '@bt/core';
import { BrandChip, Forbidden, Meter, Pager, Pill, Stat } from '@/components/admin/ui';
import { adminFilters, BRAND_NAME, isoDayEAT } from '@/server/admin/context';
import { loanDashboard, loanQs, parseLoanQuery, PER_PAGE, type LoanQuery, type SortKey } from '@/server/loan-dashboard';
import { requireStaff } from '@/server/auth';

export const metadata = { title: 'Pay Later loans' };

/** The builder's settlement desk (bank checks, settlements, reversals). */
const SETTLEMENTS_HREF = '/admin/settlements';
const BRAND_COLOR: Record<string, string> = { mruk: '#1D2366', skywood: '#B08A4E' };
const STATUS_PILL: Record<string, string> = { PENDING: 'pill-blue', COMPLETED: 'pill-green', FAILED: 'pill-grey', UNKNOWN: 'pill-amber', REVERSAL_DUE: 'pill-red', REVERSED: 'pill-violet' };
const SETTLE_PILL: Record<string, string> = { AWAITING: 'pill-blue', SETTLED: 'pill-green', OVERDUE: 'pill-red', DISPUTED: 'pill-amber' };
const ATTN: Record<string, { label: string; action: string; cls: string }> = {
  unknown: { label: 'Needs bank check', action: 'Check with bank', cls: 'pill-amber' },
  overdue: { label: 'Settlement overdue', action: 'Chase settlement', cls: 'pill-red' },
  reversal: { label: 'Reversal due', action: 'Record reversal', cls: 'pill-red' },
};

function SortTh({ q, k, label, r }: { q: LoanQuery; k: SortKey; label: string; r?: boolean }) {
  const active = q.sort === k;
  const dir = active && q.dir === 'desc' ? 'asc' : 'desc';
  return (
    <th className={r ? 'r' : undefined} aria-sort={active ? (q.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <Link href={`/admin/loans?${loanQs(q, { sort: k, dir, page: null })}`} style={{ color: 'inherit', textDecoration: 'none' }}>
        {label}
        {active ? (q.dir === 'asc' ? ' ↑' : ' ↓') : ''}
      </Link>
    </th>
  );
}

export default async function LoansPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff();
  if (!ctx.can('loans')) return <Forbidden what="Pay Later loans" />;
  const sp = await searchParams;
  const f = await adminFilters(ctx);
  const q = parseLoanQuery(sp, f.allowed, f.brand === 'all' ? 'both' : f.brand);
  const d = await loanDashboard(q);
  const fromS = isoDayEAT(q.from);
  const toS = isoDayEAT(new Date(q.to.getTime() - 1));
  const brandsShown = (['mruk', 'skywood'] as const).filter((b) => q.brands.includes(b));
  const maxTrend = Math.max(1, ...d.trend.map((t) => Object.values(t.value).reduce((a, v) => a + v, 0)));
  const maxAging = Math.max(1, ...d.aging.map((a) => a.value));
  const maxTenor = Math.max(1, ...d.byTenor.map((t) => t.value));
  const maxCat = Math.max(1, ...d.byCategory.map((c) => c.value));
  const ranges = [
    ['today', 'Today'],
    ['7d', '7 days'],
    ['30d', '30 days'],
  ] as const;
  const brandOpts = [['both', 'Both'], ...brandsShown.map((b) => [b, BRAND_NAME[b]!] as const)] as const;

  return (
    <div className="ad-stack" data-testid="loans-page">
      <div className="ad-between">
        <div className="ad-row" style={{ flexWrap: 'wrap' }} aria-label="Filters">
          {ranges.map(([k, l]) => (
            <Link key={k} href={`/admin/loans?${loanQs(q, { range: k, from: null, to: null, page: null })}`} className={q.range === k ? 'ad-btn sm' : 'ad-btn line sm'}>
              {l}
            </Link>
          ))}
          <form action="/admin/loans" className="ad-row" aria-label="Custom date range">
            <input type="hidden" name="range" value="custom" />
            <input type="hidden" name="brand" value={q.brand} />
            {q.tenor ? <input type="hidden" name="tenor" value={q.tenor} /> : null}
            <label className="ad-field" style={{ flexDirection: 'row', alignItems: 'center' }}>
              From <input type="date" name="from" defaultValue={fromS} className="ad-input" style={{ width: 150, minHeight: 36, padding: '6px 8px' }} />
            </label>
            <label className="ad-field" style={{ flexDirection: 'row', alignItems: 'center' }}>
              to <input type="date" name="to" defaultValue={toS} className="ad-input" style={{ width: 150, minHeight: 36, padding: '6px 8px' }} />
            </label>
            <button className={q.range === 'custom' ? 'ad-btn sm' : 'ad-btn line sm'} type="submit">
              Apply
            </button>
          </form>
        </div>
        <Link className="ad-btn line" href={SETTLEMENTS_HREF}>
          Azania settlements
        </Link>
      </div>
      <div className="ad-row" style={{ flexWrap: 'wrap' }}>
        {brandOpts.length > 2 &&
          brandOpts.map(([k, l]) => (
            <Link key={k} href={`/admin/loans?${loanQs(q, { brand: k, page: null })}`} className={q.brand === k ? 'ad-btn sm' : 'ad-btn line sm'} aria-current={q.brand === k ? 'true' : undefined}>
              {l}
            </Link>
          ))}
        <span className="ad-muted2" style={{ fontSize: 13, marginLeft: 8 }}>
          Months:
        </span>
        {[null, 1, 2, 3].map((t) => (
          <Link key={t ?? 'all'} href={`/admin/loans?${loanQs(q, { tenor: t, page: null })}`} className={q.tenor === t ? 'ad-btn sm' : 'ad-btn line sm'} aria-current={q.tenor === t ? 'true' : undefined}>
            {t ?? 'All'}
          </Link>
        ))}
      </div>

      <h2 className="ad-h" style={{ fontSize: 16 }}>
        Pay Later loans · {fmtDate(q.from)} – {fmtDate(new Date(q.to.getTime() - 1))} · {q.brand === 'both' ? 'Both brands' : BRAND_NAME[q.brand]}
        {q.tenor ? ` · ${q.tenor} month${q.tenor > 1 ? 's' : ''}` : ''}
      </h2>

      {d.attention.length > 0 && (
        <section className="ad-card" data-testid="loans-attention">
          <h2 className="ad-h">Needs attention</h2>
          <p className="ad-sub">Open items in all dates, oldest first. Act on them in Azania settlements.</p>
          <div style={{ overflowX: 'auto' }}>
            <table className="ad-table" style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Issue</th>
                  <th>Order</th>
                  <th>Brand</th>
                  <th className="r">Loan</th>
                  <th>Since</th>
                  <th>What to do</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.attention.map((a) => (
                  <tr key={a.kind + a.orderNumber}>
                    <td>
                      <Pill cls={ATTN[a.kind]!.cls}>{ATTN[a.kind]!.label}</Pill>
                    </td>
                    <td>
                      <Link className="num" href={`/admin/orders?o=${a.orderNumber}`}>
                        {a.orderNumber}
                      </Link>
                    </td>
                    <td>
                      <BrandChip brand={a.brand} />
                    </td>
                    <td className="r">{fmtTZS(a.amount)}</td>
                    <td className="ad-muted2">{fmtDateTime(a.since)}</td>
                    <td className="ad-muted2" style={{ fontSize: 12.5 }}>
                      {a.detail}
                    </td>
                    <td className="r">
                      <Link className="ad-btn line sm" href={SETTLEMENTS_HREF}>
                        {ATTN[a.kind]!.action}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {d.empty ? (
        <section className="ad-card" data-testid="loans-empty">
          <div className="ad-empty">No Pay Later loans in this period. Loans appear here once customers check out with Pay Later by Azania Bank.</div>
        </section>
      ) : (
        <>
          <div className="ad-stats s5" style={{ marginTop: 0 }} data-testid="loans-kpis">
            <Stat label="Loan orders" value={d.booked.count.toLocaleString('en-US')} sub={`${d.attempts} attempts`} testid="kpi-loan-orders" />
            <Stat label="Loan value booked" value={fmtTZSCompact(d.booked.value)} sub={`Average ${fmtTZS(d.avgLoan)}`} tone="az" testid="kpi-loan-value" />
            <Stat label="Cash part collected" value={fmtTZSCompact(d.cash.collected)} sub={`of ${fmtTZS(d.cash.due)} due · ${d.cash.orders} orders`} testid="kpi-cash" />
            <Stat label="Approval rate" value={d.approvalRate === null ? '—' : `${d.approvalRate}%`} sub="Completed ÷ attempts" />
            <Stat label="Share of orders" value={d.payLaterShare === null ? '—' : `${d.payLaterShare}%`} sub={`Paid with Pay Later · ${d.allOrders} orders`} />
            <Stat label="Settlement awaiting" value={fmtTZSCompact(d.settlement.awaiting.value)} sub={`${d.settlement.awaiting.count} due within 24 h`} tone="az" href={SETTLEMENTS_HREF} />
            <Stat label="Settlement overdue" value={fmtTZSCompact(d.settlement.overdue.value)} sub={`${d.settlement.overdue.count} past 24 h${d.settlement.disputed ? ` · ${d.settlement.disputed} disputed` : ''}`} tone={d.settlement.overdue.count ? 'bad' : undefined} href={SETTLEMENTS_HREF} testid="kpi-overdue" />
            <Stat label="Settled" value={fmtTZSCompact(d.settlement.settled.value)} sub={`${d.settlement.settled.count} loans`} tone="ok" />
            <Stat label="Needs bank check" value={d.unknown} sub={`${d.failed} failed${d.pending ? ` · ${d.pending} sent to bank` : ''}`} tone={d.unknown ? 'warn' : undefined} href={SETTLEMENTS_HREF} />
            <Stat label="Reversals" value={`${d.reversals.due} due`} sub={`${fmtTZS(d.reversals.dueValue)} · ${d.reversals.done} done`} tone={d.reversals.due ? 'bad' : undefined} />
          </div>
          <p className="ad-muted" style={{ fontSize: 12, margin: '-6px 0 0' }}>
            Loan orders: loans Azania Bank completed in the period (later reversals included). Average tenor {d.avgTenor ? d.avgTenor.toFixed(1) : '—'} months. Settlement figures cover loans in the period.
          </p>

          <div className="ad-grid2 wide-left">
            <section className="ad-card">
              <div className="ad-between">
                <h2 className="ad-h">Loans per {d.trendUnit}</h2>
                <div className="ad-legend">
                  {brandsShown.map((b) => (
                    <span key={b}>
                      <i style={{ background: BRAND_COLOR[b] }} />
                      {BRAND_NAME[b]}
                    </span>
                  ))}
                </div>
              </div>
              <div className="ad-bars" role="img" aria-label={`Loan value per ${d.trendUnit}, split by brand`} style={{ gap: d.trend.length > 20 ? 3 : 8 }}>
                {d.trend.map((t) => {
                  const n = (t.count.mruk ?? 0) + (t.count.skywood ?? 0);
                  return (
                    <div className="b" key={t.key} title={`${t.key}: ${n} loans, ${brandsShown.map((b) => `${BRAND_NAME[b]} ${fmtTZS(t.value[b] ?? 0)}`).join(', ')}`}>
                      {[...brandsShown].reverse().map((b, i) => (
                        <div key={b} style={{ height: `${((t.value[b] ?? 0) / maxTrend) * 100}%`, background: BRAND_COLOR[b], borderRadius: i === 0 ? '5px 5px 0 0' : 0 }} />
                      ))}
                    </div>
                  );
                })}
              </div>
              <div className="ad-barx" aria-hidden="true">
                {d.trend.map((t, i) => (
                  <span key={t.key}>{d.trend.length <= 16 || i % Math.ceil(d.trend.length / 12) === 0 ? t.label : ''}</span>
                ))}
              </div>
              <div className="ad-barx" aria-label="Loans count" style={{ fontWeight: 600 }}>
                {d.trend.map((t) => {
                  const n = (t.count.mruk ?? 0) + (t.count.skywood ?? 0);
                  return <span key={t.key}>{d.trend.length <= 16 && n ? n : ''}</span>;
                })}
              </div>
            </section>
            <section className="ad-card">
              <h2 className="ad-h">Settlement aging</h2>
              <p className="ad-sub">Open settlements by time since the loan completed</p>
              {d.aging.map((a, i) => (
                <div className="ad-hbar" key={a.label} style={{ gridTemplateColumns: '80px 1fr 110px' }}>
                  <span>{a.label}</span>
                  <Meter pct={(a.value / maxAging) * 100} color={i === 2 ? '#B4462E' : i === 1 ? '#C98A1B' : '#0098DA'} />
                  <b>
                    {a.count} · {fmtTZSCompact(a.value)}
                  </b>
                </div>
              ))}
              <h2 className="ad-h" style={{ marginTop: 20 }}>
                By tenor
              </h2>
              {d.byTenor.map((t) => (
                <div className="ad-hbar" key={t.tenor} style={{ gridTemplateColumns: '80px 1fr 110px' }}>
                  <span>
                    {t.tenor} month{t.tenor > 1 ? 's' : ''}
                  </span>
                  <Meter pct={(t.value / maxTenor) * 100} color="#0098DA" />
                  <b>
                    {t.count} · {fmtTZSCompact(t.value)}
                  </b>
                </div>
              ))}
            </section>
          </div>

          <div className="ad-grid2">
            <section className="ad-card">
              <h2 className="ad-h">By product category</h2>
              <p className="ad-sub">Value of items in loan orders</p>
              {d.byCategory.map((c) => (
                <div className="ad-hbar" key={c.name} style={{ gridTemplateColumns: '150px 1fr 80px' }}>
                  <span>{c.name}</span>
                  <Meter pct={(c.value / maxCat) * 100} />
                  <b>{fmtTZSCompact(c.value)}</b>
                </div>
              ))}
              {!d.byCategory.length && <div className="ad-empty">No completed loans in this period</div>}
            </section>
            <section className="ad-card">
              <h2 className="ad-h">Top products bought on loan</h2>
              <table className="ad-table" style={{ marginTop: 10 }}>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Brand</th>
                    <th className="r">Units</th>
                    <th className="r">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {d.topProducts.map((p) => (
                    <tr key={p.name + p.brand}>
                      <td style={{ fontWeight: 500 }}>{p.name}</td>
                      <td className="ad-muted2">{BRAND_NAME[p.brand]}</td>
                      <td className="r">{p.units}</td>
                      <td className="r" style={{ fontWeight: 600 }}>
                        {fmtTZSCompact(p.value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!d.topProducts.length && <div className="ad-empty">No completed loans in this period</div>}
            </section>
          </div>

          <section className="ad-card" data-testid="loans-table">
            <div className="ad-between">
              <h2 className="ad-h">All loan orders</h2>
              <a className="ad-btn line sm" href={`/api/admin/loans?${loanQs(q, { page: null })}`}>
                Export Excel (CSV)
              </a>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="ad-table" style={{ marginTop: 10 }}>
                <thead>
                  <tr>
                    <SortTh q={q} k="number" label="Order" />
                    <SortTh q={q} k="date" label="Date" />
                    <th>Brand</th>
                    <th>Customer</th>
                    <th>Account</th>
                    <th>Products</th>
                    <SortTh q={q} k="total" label="Order total" r />
                    <SortTh q={q} k="loan" label="Loan" r />
                    <SortTh q={q} k="cash" label="Cash" r />
                    <SortTh q={q} k="tenor" label="Months" r />
                    <SortTh q={q} k="status" label="Bank status" />
                    <th>Loan ID / CBS ref</th>
                    <th>Settlement</th>
                    <SortTh q={q} k="due" label="Due by" />
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link className="num" href={`/admin/orders?o=${r.orderNumber}`}>
                          {r.orderNumber}
                        </Link>
                      </td>
                      <td className="ad-muted2" style={{ whiteSpace: 'nowrap' }}>
                        {fmtDateTime(r.date)}
                      </td>
                      <td>
                        <BrandChip brand={r.brand} />
                      </td>
                      <td>{r.firstName}</td>
                      <td className="num">{r.account}</td>
                      <td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.products}>
                        {r.products}
                      </td>
                      <td className="r">{fmtTZS(r.orderTotal)}</td>
                      <td className="r" style={{ fontWeight: 600 }}>
                        {fmtTZS(r.loan)}
                      </td>
                      <td className="r">{r.cash ? fmtTZS(r.cash) : '—'}</td>
                      <td className="r">{r.tenor}</td>
                      <td title={r.failureReason || undefined}>
                        <Pill cls={STATUS_PILL[r.status] ?? 'pill-grey'}>{LOAN_STATUS_LABEL[r.status as LoanStatus] ?? r.status}</Pill>
                      </td>
                      <td className="num" style={{ fontSize: 11.5 }}>
                        {r.loanId || r.cbsReference ? `${r.loanId ?? '—'} / ${r.cbsReference ?? '—'}` : '—'}
                      </td>
                      <td>{r.settlement ? <Pill cls={SETTLE_PILL[r.settlement] ?? 'pill-grey'}>{SETTLEMENT_STATUS_LABEL[r.settlement as SettlementStatus] ?? r.settlement}</Pill> : '—'}</td>
                      <td className="ad-muted2" style={{ whiteSpace: 'nowrap' }}>
                        {r.dueBy ? fmtDateTime(r.dueBy) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={q.page} per={PER_PAGE} total={d.total} href={(p) => `/admin/loans?${loanQs(q, { page: p })}`} />
          </section>
        </>
      )}
    </div>
  );
}

import Link from 'next/link';
import { prisma } from '@bt/db';
import { fmtTZS, PAYMENT_METHOD_INFO, paymentLabel, type PaymentMethod } from '@bt/core';
import { BrandChip, BrandMark, Kpi, Meter, OrderPill } from '@/components/admin/ui';
import { LOW_STOCK, REORDER_STOCK, isoDayEAT, monthName, orderWhere, REVENUE_STATUSES, startOfDayEAT, startOfMonthEAT, type AdminFilters } from '@/server/admin/context';
import type { StaffContext } from '@/server/auth';
import { payLaterWork } from '@/server/admin/paylater-view';

const CHANNEL: Record<string, string> = { web: 'Web', app: 'App', azania: 'Azania app' };
const MIX_COLOR: Record<string, string> = { salary_advance: '#0098DA', azania_account: '#12164A', card: '#A7A9AC', pay_before_delivery: '#5E6378', pay_on_delivery: '#D5D7E0' };
const millions = (n: number) => `${(n / 1e6).toFixed(1)}M`;

function delta(now: number, before: number, label: string) {
  if (!before) return { text: now ? `New vs ${label}` : `No change vs ${label}`, up: true };
  const pct = ((now - before) / before) * 100;
  return { text: `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs ${label}`, up: pct >= 0 };
}

/** Owner / manager: the full multi-brand view, brands side by side (unchanged from the original dashboard). */
export async function Overview({ ctx, f, payLater }: { ctx: StaffContext; f: AdminFilters; payLater: boolean }) {
  const ow = orderWhere(f);
  const now = new Date();
  const today = startOfDayEAT(now);
  const yesterday = new Date(today.getTime() - 86_400_000);
  const month = startOfMonthEAT(now);
  const lastMonth = startOfMonthEAT(now, -1);
  const days14 = new Date(today.getTime() - 13 * 86_400_000);
  const rev = { ...ow, status: { in: REVENUE_STATUSES } };

  const [ordersToday, ordersYesterday, revMonth, revLast, toDispatch, lowStock, reorder, recent, bars, mix, regions] = await Promise.all([
    prisma.order.count({ where: { ...ow, createdAt: { gte: today } } }),
    prisma.order.count({ where: { ...ow, createdAt: { gte: yesterday, lt: today } } }),
    prisma.order.aggregate({ where: { ...rev, createdAt: { gte: month } }, _sum: { total: true } }),
    prisma.order.aggregate({ where: { ...rev, createdAt: { gte: lastMonth, lt: month } }, _sum: { total: true } }),
    prisma.order.count({ where: { ...ow, status: { in: ['approved', 'packed'] } } }),
    prisma.product.count({ where: { brandKey: { in: f.brands }, price: { gt: 0 }, stock: { lte: LOW_STOCK } } }),
    prisma.product.count({ where: { brandKey: { in: f.brands }, price: { gt: 0 }, stock: { lte: REORDER_STOCK } } }),
    ctx.can('orders') ? prisma.order.findMany({ where: ow, orderBy: { createdAt: 'desc' }, take: 6 }) : Promise.resolve([]),
    prisma.order.findMany({ where: { ...rev, createdAt: { gte: days14 } }, select: { total: true, createdAt: true, advanceLoan: { select: { amount: true, status: true } } } }),
    prisma.order.groupBy({ by: ['paymentMethod'], where: { ...ow, createdAt: { gte: month }, status: { notIn: ['cancelled'] } }, _count: { _all: true } }),
    prisma.order.groupBy({ by: ['region'], where: { ...rev, createdAt: { gte: month } }, _sum: { total: true }, orderBy: { _sum: { total: 'desc' } }, take: 6 }),
  ]);

  const [bRev, bOrders, bLoans, bCheck, bLow, work] = await Promise.all([
    prisma.order.groupBy({ by: ['brandKey'], where: { ...rev, createdAt: { gte: month } }, _sum: { total: true } }),
    prisma.order.groupBy({ by: ['brandKey'], where: { ...ow, createdAt: { gte: month } }, _count: { _all: true } }),
    // Pay Later: loans Azania completed this month (Azania loan part only), and loans that need a bank check.
    payLater ? prisma.advanceLoan.groupBy({ by: ['brandKey'], where: { brandKey: { in: f.brands }, completedAt: { gte: month }, status: { in: ['COMPLETED', 'REVERSAL_DUE', 'REVERSED'] } }, _sum: { amount: true }, _count: { _all: true } }) : Promise.resolve([]),
    payLater ? prisma.advanceLoan.groupBy({ by: ['brandKey'], where: { brandKey: { in: f.brands }, status: 'UNKNOWN' }, _count: { _all: true } }) : Promise.resolve([]),
    prisma.product.groupBy({ by: ['brandKey'], where: { brandKey: { in: f.brands }, price: { gt: 0 }, stock: { lte: LOW_STOCK } }, _count: { _all: true } }),
    payLater ? payLaterWork(f.brands) : Promise.resolve(null),
  ]);
  const perf = (b: string | null) => {
    const pick = <T extends { brandKey: string }>(rows: T[], v: (r: T) => number) => rows.filter((r) => !b || r.brandKey === b).reduce((a, r) => a + v(r), 0);
    return {
      sales: pick(bRev, (r) => r._sum.total ?? 0),
      orders: pick(bOrders, (r) => r._count._all),
      loans: pick(bLoans, (r) => r._count._all),
      loanSum: pick(bLoans, (r) => r._sum.amount ?? 0),
      check: pick(bCheck, (r) => r._count._all),
      low: pick(bLow, (r) => r._count._all),
    };
  };
  const perfCards: { key: string | null; data: ReturnType<typeof perf> }[] = [...f.brands.map((b) => ({ key: b as string | null, data: perf(b) })), ...(f.brands.length > 1 ? [{ key: null, data: perf(null) }] : [])];


  const dToday = delta(ordersToday, ordersYesterday, 'yesterday');
  const revNow = revMonth._sum.total ?? 0;
  const dRev = delta(revNow, revLast._sum.total ?? 0, monthName(lastMonth));

  // 14-day stacked bars
  const dayKeys = Array.from({ length: 14 }, (_, i) => isoDayEAT(new Date(days14.getTime() + i * 86_400_000)));
  const buckets = new Map(dayKeys.map((k) => [k, { pf: 0, sa: 0 }]));
  for (const o of bars) {
    const b = buckets.get(isoDayEAT(o.createdAt));
    if (!b) continue;
    // Pay Later orders: the Azania loan part; any cash part counts as paid by the customer.
    const loan = o.advanceLoan && o.advanceLoan.status === 'COMPLETED' ? o.advanceLoan.amount : 0;
    b.sa += loan;
    b.pf += o.total - loan;
  }
  const maxDay = Math.max(1, ...[...buckets.values()].map((b) => b.pf + b.sa));
  const mixTotal = mix.reduce((a, m) => a + m._count._all, 0) || 1;
  const mixRows = (Object.keys(PAYMENT_METHOD_INFO) as PaymentMethod[]).filter((k) => payLater || k !== 'salary_advance' || mix.some((m) => m.paymentMethod === k)).map((k) => ({ k, pct: Math.round(((mix.find((m) => m.paymentMethod === k)?._count._all ?? 0) / mixTotal) * 100) }));
  const regionMax = Math.max(1, ...regions.map((r) => r._sum.total ?? 0));

  return (
    <div className="ad-stack" data-testid="dash-overview">
      <div className="ad-grid4">
        <Kpi label="Orders today" value={ordersToday.toLocaleString('en-US')} delta={dToday.text} color={dToday.up ? '#16825D' : '#B4462E'} />
        <Kpi label={`Revenue, ${monthName(now)}`} value={`TZS ${millions(revNow)}`} delta={dRev.text} color={dRev.up ? '#16825D' : '#B4462E'} />
        {work ? (
          <Kpi label="Pay Later to act on" value={work.action} delta={work.action ? `${work.unknown} bank check · ${work.overdue.n} settlement overdue · ${work.reversals.n} reversal` : 'All loans settled on time'} color={work.action ? '#B4462E' : '#16825D'} />
        ) : (
          <Kpi label="Cleared to dispatch" value={toDispatch} delta={toDispatch ? 'Paid or confirmed, not yet sent' : 'Nothing waiting'} color="#0070A8" />
        )}
        <Kpi label="Low-stock SKUs" value={lowStock} delta={reorder ? `${reorder} need reorder today` : 'Stock healthy'} color={reorder ? '#B4462E' : '#16825D'} />
      </div>

      <div className="ad-bperf" style={{ ['--cols' as string]: perfCards.length }} aria-label={`Brand performance, ${monthName(now)}`}>
        {perfCards.map(({ key, data }) => (
          <section key={key ?? 'all'} className={`ad-card ${key ?? ''}`} data-testid={`perf-${key ?? 'all'}`}>
            {key ? (
              <BrandMark brand={key}>{monthName(now)} to date</BrandMark>
            ) : (
              <div>
                <h2 className="ad-h">Both brands combined</h2>
                <p className="ad-sub">{monthName(now)} to date</p>
              </div>
            )}
            <div className="m">
              <div>
                <div className="l">Sales</div>
                <div className="v">TZS {millions(data.sales)}</div>
                <div className="d">Confirmed orders</div>
              </div>
              <div>
                <div className="l">Orders</div>
                <div className="v">{data.orders.toLocaleString('en-US')}</div>
                <div className="d">Placed this month</div>
              </div>
              {payLater && (
                <div>
                  <div className="l">Pay Later loans</div>
                  <div className="v">{data.loans}</div>
                  <div className="d">{data.check ? `${data.check} need bank check` : `TZS ${millions(data.loanSum)} from Azania`}</div>
                </div>
              )}
              <div>
                <div className="l">Low stock</div>
                <div className="v" style={data.low ? { color: '#B4462E' } : undefined}>
                  {data.low}
                </div>
                <div className="d">SKUs at {LOW_STOCK} or fewer</div>
              </div>
            </div>
          </section>
        ))}
      </div>


      <div className="ad-split">
        <section className="ad-card">
          <div className="ad-between" style={{ alignItems: 'baseline' }}>
            <div>
              <h2 className="ad-h">Revenue, last 14 days</h2>
              <p className="ad-sub">TZS millions · confirmed orders, all channels</p>
            </div>
            <div className="ad-legend">
              <span>
                <i style={{ background: '#12164A' }} />
                Paid by customer
              </span>
              {payLater && (
                <span>
                  <i style={{ background: '#0098DA' }} />
                  Azania loan (Pay Later)
                </span>
              )}
            </div>
          </div>
          <div className="ad-bars" role="img" aria-label="Daily revenue for the last 14 days, split by paid by the customer and Azania Pay Later loans">
            {dayKeys.map((k) => {
              const b = buckets.get(k)!;
              return (
                <div className="b" key={k} title={`${k}: paid by customer ${fmtTZS(b.pf)}${payLater ? `, Azania loans ${fmtTZS(b.sa)}` : ''}`}>
                  <div className="sa" style={{ height: `${(b.sa / maxDay) * 100}%` }} />
                  <div className="pf" style={{ height: `${(b.pf / maxDay) * 100}%` }} />
                </div>
              );
            })}
          </div>
          <div className="ad-barx" aria-hidden="true">
            {dayKeys.map((k) => (
              <span key={k}>{Number(k.slice(8))}</span>
            ))}
          </div>
        </section>
        <section className="ad-card ad-stack s12">
          <h2 className="ad-h">Payment mix</h2>
          <p className="ad-sub" style={{ marginTop: -8 }}>
            Share of orders, {monthName(now)}
          </p>
          {mixRows.map((m) => (
            <div key={m.k}>
              <div className="ad-between" style={{ fontSize: 13 }}>
                <span>{paymentLabel(m.k)}</span>
                <b>{m.pct}%</b>
              </div>
              <Meter pct={m.pct} color={MIX_COLOR[m.k]} />
            </div>
          ))}
        </section>
      </div>

      <div className="ad-split">
        <section className="ad-card">
          <div className="ad-between">
            <h2 className="ad-h">Recent orders</h2>
            {ctx.can('orders') && (
              <Link href="/admin/orders" style={{ fontSize: 13, fontWeight: 500, textDecoration: 'none' }}>
                View all
              </Link>
            )}
          </div>
          <div className="ad-scroll">
            <table className="ad-table cards" style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th className="hide-sm">Channel</th>
                  <th className="hide-sm">Payment</th>
                  <th>Status</th>
                  <th className="r">Amount</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((o) => (
                  <tr key={o.id} className="link">
                    <td className="ca">
                      <Link className="num stretch" href={`/admin/orders?o=${o.number}`} style={{ textDecoration: 'none' }}>
                        {o.number}
                      </Link>
                      <div style={{ marginTop: 3 }}>
                        <BrandChip brand={o.brandKey} />
                      </div>
                    </td>
                    <td className="cc">{o.contactName}</td>
                    <td className="ad-muted2 hide-sm">{CHANNEL[o.channel] ?? o.channel}</td>
                    <td className="ad-muted2 hide-sm">{paymentLabel(o.paymentMethod as PaymentMethod)}</td>
                    <td className="cd">
                      <OrderPill status={o.status} />
                    </td>
                    <td className="r cb" style={{ fontWeight: 500 }}>
                      {fmtTZS(o.total)}
                    </td>
                  </tr>
                ))}
                {!recent.length && (
                  <tr>
                    <td colSpan={6} className="ad-empty">
                      No orders yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section className="ad-card">
          <h2 className="ad-h">Sales by region</h2>
          <p className="ad-sub">{monthName(now)} · TZS</p>
          <div style={{ marginTop: 6 }}>
            {regions.map((r) => (
              <div className="ad-hbar" key={r.region}>
                <span>{r.region}</span>
                <Meter pct={((r._sum.total ?? 0) / regionMax) * 100} />
                <b>{millions(r._sum.total ?? 0)}</b>
              </div>
            ))}
            {!regions.length && <div className="ad-empty">No confirmed sales this month yet</div>}
          </div>
        </section>
      </div>
    </div>
  );
}

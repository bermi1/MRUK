import Link from 'next/link';
import { prisma, type Prisma } from '@bt/db';
import { fmtTZS, formatTzPhone, LOAN_STATUS_LABEL, type LoanStatus } from '@bt/core';
import { BrandChip, Forbidden, Pager, pageParam } from '@/components/admin/ui';
import { initials } from '@/lib/format';
import { adminFilters, orderWhere, REVENUE_STATUSES } from '@/server/admin/context';
import { payLaterScope } from '@/server/admin/paylater-view';
import { requireStaff } from '@/server/auth';

export const metadata = { title: 'Customers' };

const CHANNEL: Record<string, string> = { web: 'Web', app: 'App', azania: 'Azania app' };
const PER = 50;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff();
  if (!ctx.can('customers')) return <Forbidden what="customer records" />;
  const sp = await searchParams;
  const f = await adminFilters(ctx);
  const ow = orderWhere(f);
  const pl = (await payLaterScope(f.brands)).show;
  const q = (sp.q ?? '').trim().slice(0, 60);
  const digits = q.replace(/\D/g, '');
  const where: Prisma.CustomerWhereInput = {
    deletedAt: null,
    orders: { some: ow },
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, ...(digits.length >= 3 ? [{ phone: { contains: digits.replace(/^0/, '') } }] : []), { email: { contains: q, mode: 'insensitive' } }] } : {}),
  };
  const page = pageParam(sp.page);
  const [total, customers] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
    where,
    skip: (page - 1) * PER,
    take: PER,
    orderBy: { createdAt: 'desc' },
    include: {
      addresses: { where: { isDefault: true }, take: 1 },
      orders: { where: ow, orderBy: { createdAt: 'desc' }, select: { brandKey: true, total: true, status: true, channel: true, region: true, advanceLoan: { select: { status: true, tenorMonths: true } } } },
    },
  }),
  ]);
  const rows = customers
    .map((c) => {
      const ltv = c.orders.filter((o) => REVENUE_STATUSES.includes(o.status)).reduce((a, o) => a + o.total, 0);
      // Latest Pay Later loan (Azania); repayments are between the customer and Azania Bank.
      const l = c.orders.find((o) => o.advanceLoan)?.advanceLoan;
      const adv = l
        ? { text: `${LOAN_STATUS_LABEL[l.status as LoanStatus] ?? l.status} · ${l.tenorMonths} mo`, color: l.status === 'UNKNOWN' || l.status === 'REVERSAL_DUE' ? '#8A5A00' : l.status === 'COMPLETED' ? '#0070A8' : '#8A8EA3' }
        : { text: 'None', color: '#8A8EA3' };
      return { c, ltv, adv, brands: [...new Set(c.orders.map((o) => o.brandKey))].sort(), region: c.addresses[0]?.region ?? c.orders[0]?.region ?? '—', channel: CHANNEL[c.orders[0]?.channel ?? ''] ?? '—' };
    });

  return (
    <section className="ad-card">
      <div className="ad-between">
        <div>
          <h2 className="ad-h">Customers</h2>
          <p className="ad-sub">{total} customer{total === 1 ? '' : 's'} · newest first · records linked to orders, payments and warranties{f.brand !== 'all' ? ` · ${f.brand === 'mruk' ? 'Mr UK' : 'Skywood'} buyers` : ''}</p>
        </div>
        <form action="/admin/customers" role="search" className="ad-row">
          <input className="ad-input" name="q" defaultValue={q} placeholder="Name, phone or email" aria-label="Search customers" style={{ width: 240 }} />
          <button className="ad-btn line" type="submit">
            Search
          </button>
        </form>
      </div>
      <div className="ad-scroll">
        <table className="ad-table cards" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th className="hide-sm">Region</th>
              <th className="hide-sm">Channel</th>
              <th className="c hide-sm">Orders</th>
              {pl && <th>Pay Later</th>}
              <th className="r">Lifetime value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ c, ltv, adv, brands, region, channel }) => (
              <tr key={c.id} className="link">
                <td className="ca">
                  <div className="ad-row" style={{ flexWrap: 'nowrap' }}>
                    <span style={{ width: 32, height: 32, borderRadius: '50%', background: '#E8EAF4', color: '#12164A', fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{initials(c.name || '?')}</span>
                    <span className="ad-sp">
                      <Link href={`/admin/customers/${c.id}`} className="stretch" style={{ fontWeight: 500, color: '#12152B', textDecoration: 'none' }}>
                        {c.name || 'Unnamed'}
                      </Link>
                      {brands.map((b) => (
                        <BrandChip key={b} brand={b} />
                      ))}
                    </span>
                  </div>
                </td>
                <td className="ad-muted2 cc nw">{formatTzPhone(c.phone)}</td>
                <td className="hide-sm">{region}</td>
                <td className="ad-muted2 hide-sm">{channel}</td>
                <td className="c hide-sm">{c.orders.length}</td>
                {pl && <td className="cd" style={{ color: adv.color, fontWeight: 500 }}>{adv.text}</td>}
                <td className="r cb" style={{ fontWeight: 600 }}>
                  {fmtTZS(ltv)}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={pl ? 7 : 6} className="ad-empty">
                  No customers found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={page} per={PER} total={total} href={(n) => `/admin/customers?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) })}`} />
    </section>
  );
}

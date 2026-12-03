import Link from 'next/link';
import { staffLogoutAction } from '@/app/actions/admin';
import { NavLink, PageTitle } from '@/components/admin/NavLink';
import { SideToggle } from '@/components/admin/SideToggle';
import { TopControls } from '@/components/admin/TopControls';
import { ICON } from '@/components/admin/ui';
import { initials } from '@/lib/format';
import { DotIcon } from '@/components/icons';
import { adminFilters, branchOptions, navCounts, newOrdersSnapshot } from '@/server/admin/context';
import { OrderAlert } from '@/components/admin/OrderAlert';
import { bankMode } from '@/server/admin/files';
import { getPayLaterStates } from '@/server/paylater';
import { requireStaff } from '@/server/auth';
import { myOpenTaskCount } from '@/server/tasks';
import { payLaterScope, payLaterWork } from '@/server/admin/paylater-view';

export const dynamic = 'force-dynamic';

const TITLES: Record<string, string> = {
  '': 'Dashboard',
  orders: 'Orders',
  invoices: 'Invoices',
  advance: 'Salary Advance history',
  settlements: 'Azania settlements',
  customers: 'Customers',
  products: 'Products and photos',
  inventory: 'Inventory',
  catalog: 'Brands and categories',
  promos: 'Promotions and deals',
  marketing: 'Marketing',
  cms: 'Website CMS',
  tickets: 'Support tickets',
  reports: 'Reports',
  loans: 'Pay Later loans',
  settings: 'Settings and users',
  search: 'Search',
  tasks: 'My tasks',
  account: 'My account',
};

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  // The password page lives inside this layout, so the layout itself must allow a pending password change.
  const ctx = await requireStaff(undefined, { allowPasswordChange: true });
  const f = await adminFilters(ctx);
  const [counts, branches, myTasks, newOrders, payLater, pl] = await Promise.all([navCounts(ctx, f), branchOptions(), ctx.mustChangePassword ? 0 : myOpenTaskCount(ctx, f.brands), newOrdersSnapshot(ctx), getPayLaterStates(), payLaterScope(f.brands)]);
  // Pay Later pages appear only while Pay Later is on for one of the staff member's brands (or loans there still need work).
  const plWork = pl.show && ctx.can('advance') ? await payLaterWork(f.brands) : null;
  const nav: { group?: string; href: string; label: string; d: string; perm: string; alt?: string; badge?: number }[] = [
    { group: 'MY WORK', href: '/admin', label: 'Dashboard', d: ICON.dash, perm: 'dashboard' },
    { href: '/admin/tasks', label: 'My tasks', d: ICON.task, perm: 'dashboard', badge: myTasks },
    { group: 'SALES', href: '/admin/orders', label: 'Orders', d: ICON.orders, perm: 'orders', badge: counts.orders },
    { href: '/admin/invoices', label: 'Invoices', d: ICON.invoice, perm: 'invoices' },
    ...(pl.show
      ? [
          { href: '/admin/loans', label: 'Pay Later loans', d: ICON.adv, perm: 'loans' },
          { href: '/admin/settlements', label: 'Azania settlements', d: ICON.invoice, perm: 'advance', badge: plWork?.action },
        ]
      : []),
    { href: '/admin/customers', label: 'Customers', d: ICON.cust, perm: 'customers' },
    { group: 'CATALOGUE', href: '/admin/products', label: 'Products and photos', d: ICON.prod, perm: 'products', badge: counts.drafts },
    { href: '/admin/inventory', label: 'Inventory', d: ICON.inv, perm: 'inventory', badge: counts.lowStock },
    { href: '/admin/catalog', label: 'Brands and categories', d: ICON.cat, perm: 'catalog' },
    { group: 'MARKETING', href: '/admin/promos', label: 'Promotions and deals', d: ICON.promo, perm: 'promos' },
    { href: '/admin/marketing', label: 'Campaigns and loyalty', d: ICON.mkt, perm: 'marketing' },
    { href: '/admin/cms', label: 'Website CMS', d: ICON.cms, perm: 'cms' },
    { group: 'SYSTEM', href: '/admin/tickets', label: 'Support tickets', d: ICON.tk, perm: 'tickets', badge: counts.tickets },
    { href: '/admin/reports', label: 'Reports', d: ICON.rep, perm: 'reports' },
    // Store managers reach Settings for the Pay Later switch only ('paylater.toggle').
    { href: '/admin/settings', label: 'Settings and users', d: ICON.set, perm: 'settings', alt: 'paylater.toggle' },
  ];
  const visible = ctx.mustChangePassword ? [] : nav.filter((n) => ctx.can(n.perm) || (!!n.alt && ctx.can(n.alt)));
  // Keep group headings when the first item of a group is hidden.
  let lastGroup = '';
  const groupOf = (i: number) => {
    for (let k = nav.indexOf(visible[i]!); k >= 0; k--) if (nav[k]!.group) return nav[k]!.group!;
    return '';
  };
  const mode = bankMode();
  // Sidebar status reads the Pay Later switches, not just the adapter, so staff never see "Connected" while Pay Later is off.
  const plOn = (['mruk', 'skywood'] as const).filter((b) => payLater[b].enabled).map((b) => (b === 'mruk' ? 'Mr UK' : 'Skywood'));
  return (
    <div className="ad-shell">
      <aside className="ad-side" aria-label="Admin navigation">
        <div className="ad-sidehead">
        <Link href="/admin" className="ad-brand">
          <span className="logo">
            <img src="/brand/mruk.png" alt="Mr UK" />
          </span>
          <span>
            <b>Commerce OS</b>
            <small>Mr UK and Skywood</small>
          </span>
        </Link>
          <SideToggle tasks={myTasks} />
        </div>
        <nav id="ad-sidenav">
          {visible.map((n, i) => {
            const g = groupOf(i);
            const head = g !== lastGroup ? g : '';
            lastGroup = g;
            return (
              <div key={n.href}>
                {head && <div className="ad-grp">{head}</div>}
                <NavLink href={n.href} label={n.label} d={n.d} badge={n.badge} />
              </div>
            );
          })}
        </nav>
        <div className="ad-spacer" />
        {/* Staff who switch Pay Later always see its state; others only while it is on (or loans need work). */}
        {(pl.show || ctx.can('settings') || ctx.can('paylater.toggle')) && (
        <div className={`ad-bank ${plOn.length ? '' : 'off'}`} data-testid="side-paylater">
          <span className="ic">
            <img src="/brand/azania-mark.png" alt="" />
          </span>
          <span>
            <b>Pay Later by Azania</b>
            <small>
              <DotIcon size={7} /> {plOn.length ? `On: ${plOn.join(' and ')}` : 'Off on both stores'} · {mode === 'mock' ? 'test link' : 'live link'}
            </small>
          </span>
        </div>
        )}
        <div className="ad-user">
          <span className="av" aria-hidden="true">
            {initials(ctx.name)}
          </span>
          <Link href="/admin/account" className="ad-me" title="My account and password">
            <b>{ctx.name}</b>
            <small>{ctx.roleName} · My account</small>
          </Link>
          <form action={staffLogoutAction}>
            <button type="submit" className="ad-signout">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <div className="ad-main">
        <header className="ad-top" data-brand={f.brand}>
          <PageTitle titles={TITLES} />
          {!ctx.mustChangePassword && (
            <>
          <form action="/admin/search" className="ad-search" role="search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8A8EA3" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input name="q" type="search" placeholder="Search orders, SKUs, customers, invoices" aria-label="Search orders, products, customers and invoices" maxLength={80} />
          </form>
          <TopControls brand={f.brand} brands={f.allowed} branch={f.branch ?? 'all'} branches={branches} />
            </>
          )}
        </header>
        <main className="ad-body" id="main">
          {!ctx.mustChangePassword && ctx.can('orders.write') && <OrderAlert initial={newOrders} />}
          {ctx.usingIssuedPassword && !ctx.mustChangePassword && (
            <div className="ad-alert warn ad-pwbanner" role="status">
              <span>You are still using the password you were given. Choose your own password to keep this account safe.</span>
              <Link className="ad-btn sm" href="/admin/account">
                Change password
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

import Link from 'next/link';
import { dashboardSections, greeting } from '@bt/core';
import { TaskList } from '@/components/admin/TaskList';
import { Forbidden } from '@/components/admin/ui';
import { PayLaterStatus } from '@/components/admin/PayLaterSwitch';
import { payLaterAdminStates } from '@/server/paylater';
import { adminFilters } from '@/server/admin/context';
import { loadTasks } from '@/server/admin/taskview';
import { requireStaff } from '@/server/auth';
import { maybeSweep } from '@/server/task-sweep';
import { payLaterScope } from '@/server/admin/paylater-view';
import { Overview } from './_dashboard/Overview';
import { CatalogueWidgets, FinanceWidgets, MarketingWidgets, OrderDeskWidgets, PaymentQueueWidget, SupportWidgets, TeamsWidget, WarehouseWidgets } from './_dashboard/RoleWidgets';

export const metadata = { title: 'Dashboard' };

const brandText = (b: string[]) => (b.includes('*') ? 'Mr UK and Skywood' : b.map((x) => (x === 'mruk' ? 'Mr UK' : 'Skywood')).join(' and ') || 'No brand');

export default async function Dashboard() {
  const ctx = await requireStaff();
  if (!ctx.permissions.length)
    return (
      <div className="ad-card" style={{ maxWidth: 560 }} data-testid="awaiting-role">
        <h2 className="ad-h">Welcome, {ctx.name.split(' ')[0]}</h2>
        <p className="ad-muted2" style={{ fontSize: 14, lineHeight: 1.6 }}>
          Your account is ready. An Admin still has to give you a role; your menus appear here as soon as they do.
        </p>
      </div>
    );
  if (!ctx.can('dashboard')) return <Forbidden what="the dashboard" />;
  await maybeSweep();
  const f = await adminFilters(ctx);
  const { sections } = dashboardSections(ctx.permissions);
  const has = (s: (typeof sections)[number]) => sections.includes(s);
  const [tasks, pl] = await Promise.all([loadTasks(ctx, f.brands, 'mine', { take: 6 }), payLaterScope(f.brands)]);
  const first = ctx.name.split(' ')[0] ?? ctx.name;
  // Owners and managers see the Pay Later switch state at a glance.
  const plRole = ctx.can('settings') || ctx.can('paylater.toggle');
  const plStates = plRole ? await payLaterAdminStates() : null;
  const plBrands = (['mruk', 'skywood'] as const).filter((b) => f.brands.includes(b));

  return (
    <div className="ad-stack" data-role={ctx.role}>
      <section className="ad-card ad-hello" data-testid="dash-hello">
        <div>
          <h2 className="ad-hello-h">
            {greeting()}, {first}
          </h2>
          <p className="ad-sub">
            {ctx.roleName} · {brandText(f.brands)}
            {f.branch ? ` · ${f.branch}` : ''} · {tasks.total ? `${tasks.total} open task${tasks.total === 1 ? '' : 's'} for you` : 'nothing waiting for you'}
          </p>
          {plStates && plBrands.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <PayLaterStatus states={plStates} brands={plBrands} canChange />
            </div>
          )}
        </div>
      </section>

      <section className="ad-card" data-testid="dash-tasks">
        <div className="ad-between">
          <div>
            <h2 className="ad-h">My tasks</h2>
            <p className="ad-sub">Routed to you or your team · most urgent first</p>
          </div>
          <Link href="/admin/tasks" className="ad-wlink">
            {tasks.total > tasks.items.length ? `All ${tasks.total} tasks` : 'Task list'}
          </Link>
        </div>
        <TaskList tasks={tasks.items} showTeam={ctx.role === 'owner'} grid />
      </section>

      {has('teams') && <TeamsWidget f={f} />}
      {has('overview') && <Overview ctx={ctx} f={f} payLater={pl.show} />}
      {has('orderdesk') && <OrderDeskWidgets f={f} />}
      {ctx.can('payments.approve') && !has('overview') && <PaymentQueueWidget f={f} />}
      {has('finance') && <FinanceWidgets f={f} payLater={pl.show} />}
      {has('warehouse') && <WarehouseWidgets f={f} payLater={pl.show} />}
      {has('support') && <SupportWidgets ctx={ctx} f={f} payLater={pl.show} />}
      {has('catalogue') && <CatalogueWidgets f={f} showCms={ctx.can('cms')} showPromos={ctx.can('promos')} />}
      {has('marketing') && <MarketingWidgets f={f} />}
    </div>
  );
}

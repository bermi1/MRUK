import { expect, test } from './fixtures';
import { db, staffSignIn } from './staff';

/**
 * Admin › Pay Later loans: finance/admin see KPIs, the needs-attention list and the loan table;
 * other staff are refused (page and CSV). One test loan is attached to a recent seeded order and
 * removed afterwards, so the dashboard never shows invented data.
 */
const TAG = 'e2e-loans-dashboard';
let loanId = '';
let orderNumber = '';
// The seed has its own demo loans (last 30 days): the test loan sits on an older day of its own.
const DAY = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
const RANGE = `range=custom&from=${DAY}&to=${DAY}&brand=mruk&tenor=2`;

test.beforeAll(async () => {
  const c = db();
  const order = await c.order.findFirst({ where: { brandKey: 'mruk', advanceLoan: null, status: { notIn: ['cancelled', 'rejected'] } }, orderBy: { createdAt: 'desc' } });
  if (!order) throw new Error('Seed has no Mr UK order to attach a test loan to');
  orderNumber = order.number;
  const completedAt = new Date(`${DAY}T09:01:00Z`); // 12:01 in Dar es Salaam
  const loan = await c.advanceLoan.create({
    data: {
      orderId: order.id,
      brandKey: 'mruk',
      idempotencyKey: `${TAG}-${Date.now()}`,
      accountEnc: 'e2e-not-a-real-account',
      accountLast4: '4321',
      amount: Math.min(order.total, 500_000),
      cashAmount: Math.max(0, order.total - 500_000),
      tenorMonths: 2,
      status: 'COMPLETED',
      loanId: 'E2E-LN-1',
      cbsReference: 'E2E-CBS-1',
      requestedAt: new Date(`${DAY}T09:00:00Z`),
      completedAt,
      settlements: { create: { kind: 'LOAN', amount: Math.min(order.total, 500_000), dueBy: new Date(completedAt.getTime() + 24 * 3_600_000), batchDate: completedAt.toISOString().slice(0, 10), status: 'AWAITING' } },
    },
  });
  loanId = loan.id;
  await c.$disconnect();
});

test.afterAll(async () => {
  const c = db();
  if (loanId) await c.advanceLoan.delete({ where: { id: loanId } }).catch(() => undefined);
  await c.$disconnect();
});

for (const email of ['bernard@bermitechs.com', 'finance@mruk.co.tz']) {
  test(`${email.split('@')[0]} sees Pay Later loan KPIs, attention list and table`, async ({ page }) => {
    await staffSignIn(page, email);
    await expect(page.locator('a.ad-nav[href="/admin/loans"]')).toBeVisible();
    await page.goto(`/admin/loans?${RANGE}`);
    await expect(page.getByTestId('loans-kpis')).toBeVisible();
    await expect(page.getByTestId('kpi-loan-orders')).toContainText('1');
    await expect(page.getByTestId('kpi-overdue')).toContainText('past 24 h');
    await expect(page.getByTestId('loans-attention')).toContainText(orderNumber);
    const table = page.getByTestId('loans-table');
    await expect(table).toContainText(orderNumber);
    await expect(table).toContainText('****4321');
    await expect(table).toContainText('E2E-LN-1');
    // Export is audited.
    const res = await page.request.get(`/api/admin/loans?${RANGE}`);
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain(orderNumber);
    const c = db();
    expect(await c.auditLog.count({ where: { action: 'loans.export' } })).toBeGreaterThan(0);
    await c.$disconnect();
  });
}

test('staff without the loans permission are refused', async ({ page }) => {
  await staffSignIn(page, 'daudi@mruk.co.tz');
  await expect(page.locator('a.ad-nav[href="/admin/loans"]')).toHaveCount(0);
  await page.goto('/admin/loans');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await expect(page.getByTestId('loans-kpis')).toHaveCount(0);
  const res = await page.request.get('/api/admin/loans');
  expect(res.status()).toBe(403);
});

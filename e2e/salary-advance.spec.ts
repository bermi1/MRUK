import { PrismaClient } from '@prisma/client';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { DB_URL, setPayLater, signInOwner } from './paylater';

/**
 * Pay Later through Azania Bank's Partner Advance API, against the mock bank
 * (packages/integrations/src/azania-advance.ts: OTP 123456; 0210000581234 limit 150,000;
 * 0210000777777 → FAILED; 0210000888888 → timeout).
 */
const PRODUCT = 'mruk-surface-pump'; // TZS 350,000: above the 150,000 limit, so part is paid in cash
const db = new PrismaClient({ datasources: { db: { url: DB_URL } } });
let splitOrder = '';
let unknownOrder = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }, info) => {
  await setPayLater(browser, info.project.use.baseURL!, { mruk: true });
  await db.product.update({ where: { id: PRODUCT }, data: { stock: 30 } });
});
test.afterAll(async () => {
  await db.$disconnect();
});

async function toPayLater(page: Page) {
  await page.goto(`/mruk/p/${PRODUCT}`);
  await page.getByRole('button', { name: '3 months' }).click();
  await page.getByTestId('buy-now').click();
  await expect(page).toHaveURL(/\/mruk\/checkout/);
  await page.locator('input[name=name]').fill('Neema Mushi');
  await page.locator('input[name=phone]').fill('+255 754 000 214');
  await page.locator('input[name=address]').fill('Plot 12, Mikocheni B, near the market');
  await page.getByTestId('consent').check();
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('paylater-step')).toBeVisible();
}

async function verify(page: Page, account: string) {
  await page.getByTestId('pl-account').fill(account);
  await page.getByTestId('pl-send-code').click();
  await expect(page.getByTestId('pl-code-sent')).toContainText(`•••• ${account.slice(-4)}`);
  await page.getByTestId('pl-otp').fill('123456');
  await page.getByTestId('pl-verify').click();
  await expect(page.getByTestId('pl-limit')).toBeVisible();
}

async function signAndConfirm(page: Page) {
  await page.getByTestId('pl-signature').fill('Neema Mushi');
  await page.getByTestId('pl-consent-0').check();
  await page.getByTestId('pl-consent-1').check();
  await page.getByTestId('pl-confirm').click();
}

const tzs = (n: number) => `TZS ${n.toLocaleString('en-US')}`;

test('wrong OTP shows an error and the attempts left; no 6 or 12 month terms', async ({ page }) => {
  await toPayLater(page);
  await page.getByTestId('pl-account').fill('0210000581234');
  await page.getByTestId('pl-send-code').click();
  await page.getByTestId('pl-otp').fill('000000');
  await page.getByTestId('pl-verify').click();
  await expect(page.getByTestId('pl-error')).toHaveText('That code is not correct. Please try again.');
  await expect(page.getByTestId('pl-attempts')).toHaveText('4 attempts left');
  await expect(page.getByTestId('pl-resend')).toBeDisabled();
  await expect(page.getByTestId('pl-limit')).toHaveCount(0);
});

test('browse → Pay Later (split: loan up to the limit, rest in cash) → confirm → loan details on the confirmation', async ({ page }) => {
  await toPayLater(page);
  const total = Number((await page.getByTestId('pl-order-total').textContent())!.replace(/\D/g, ''));
  expect(total).toBeGreaterThan(150_000);
  await verify(page, '0210000581234');
  await expect(page.getByTestId('pl-limit')).toHaveText(tzs(150_000));
  for (const m of [1, 2, 3]) await expect(page.getByTestId(`pl-tenor-${m}`)).toBeVisible();
  await expect(page.getByTestId('pl-tenor-6')).toHaveCount(0);
  await page.getByTestId('pl-tenor-3').click();
  await expect(page.getByTestId('pl-loan-part')).toHaveText(tzs(150_000));
  await expect(page.getByTestId('pl-cash-part')).toHaveText(tzs(total - 150_000));
  await expect(page.getByTestId('pl-policy')).toContainText('before your order is dispatched');
  await signAndConfirm(page);
  await expect(page).toHaveURL(/\/mruk\/order\/MU-/, { timeout: 30_000 });
  splitOrder = (await page.getByTestId('order-number').textContent())!.trim();
  await expect(page.getByTestId('loan-card')).toHaveAttribute('data-status', 'COMPLETED');
  await expect(page.getByTestId('loan-id')).toHaveText(/^MOCKLN\d+$/);
  await expect(page.getByTestId('loan-cbs')).toHaveText(/^MOCKCBS/);
  // MOCK interest: 5% per month flat → 150,000 × 3 × 5% = 22,500.
  await expect(page.getByTestId('loan-interest')).toHaveText(tzs(22_500));
  await expect(page.getByTestId('loan-outstanding')).toHaveText(tzs(172_500));
  await expect(page.getByTestId('loan-cash')).toHaveText(tzs(total - 150_000));

  const o = await db.order.findUniqueOrThrow({ where: { number: splitOrder }, include: { advanceLoan: { include: { settlements: true } }, payments: true } });
  expect(o.status).toBe('approved');
  expect(o.months).toBe(3);
  expect(o.advanceLoan).toMatchObject({ status: 'COMPLETED', amount: 150_000, cashAmount: total - 150_000, accountLast4: '1234' });
  expect(o.advanceLoan!.accountEnc).not.toContain('0210000581234');
  expect(o.advanceLoan!.settlements).toHaveLength(1);
  expect(o.advanceLoan!.settlements[0]).toMatchObject({ kind: 'LOAN', status: 'AWAITING', amount: 150_000 });
  expect(o.advanceLoan!.settlements[0]!.dueBy.getTime() - o.advanceLoan!.completedAt!.getTime()).toBe(24 * 3_600_000);
  expect(o.payments.map((p) => [p.method, p.status, p.amount]).sort()).toEqual([
    ['cash', 'pending', total - 150_000],
    ['salary_advance', 'captured', 150_000],
  ]);
  // Audit trail without PII.
  const logs = await db.auditLog.findMany({ where: { entity: 'AdvanceLoan', entityId: o.advanceLoan!.id } });
  expect(logs.length).toBeGreaterThan(0);
  expect(JSON.stringify(logs)).not.toContain('0210000581234');
});

test('FAILED loan from the bank: graceful message, cart kept, nothing to dispatch', async ({ page }) => {
  await toPayLater(page);
  await verify(page, '0210000777777');
  await signAndConfirm(page);
  await expect(page.getByTestId('pl-error')).toContainText('Azania Bank could not approve this loan');
  await expect(page).toHaveURL(/\/mruk\/checkout/);
  const l = await db.advanceLoan.findFirstOrThrow({ where: { accountLast4: '7777' }, orderBy: { createdAt: 'desc' }, include: { order: true } });
  expect(l.status).toBe('FAILED');
  expect(l.failureReason).toBe('Insufficient Balance');
  expect(l.order.status).toBe('rejected');
  await page.goto('/mruk/cart');
  await expect(page.getByText(/Surface/i).first()).toBeVisible();
});

test('timeout: order saved as "needs bank check", Finance gets a task, no retry', async ({ page }) => {
  await toPayLater(page);
  await verify(page, '0210000888888');
  await signAndConfirm(page);
  await expect(page).toHaveURL(/\/mruk\/order\/MU-/, { timeout: 30_000 });
  unknownOrder = (await page.getByTestId('order-number').textContent())!.trim();
  await expect(page.getByTestId('loan-unknown')).toContainText('We are confirming your Pay Later loan with Azania Bank');
  const o = await db.order.findUniqueOrThrow({ where: { number: unknownOrder }, include: { advanceLoan: true } });
  expect(o.status).toBe('bank_review');
  expect(o.advanceLoan!.status).toBe('UNKNOWN');
  const task = await db.staffTask.findFirst({ where: { entityId: unknownOrder, kind: 'loan.unknown', status: 'open' } });
  expect(task?.roleId).toBe('finance');
  expect(task?.detail).toContain('•••• 8888');
  expect(task?.detail).not.toContain('0210000888888');
});

test('admin: settlement page shows the loan, marks the batch settled, resolves the bank check', async ({ page }) => {
  test.skip(!splitOrder || !unknownOrder, 'needs the purchases above');
  await signInOwner(page);
  await page.goto('/admin/settlements');
  await expect(page.getByTestId('settlements-page')).toBeVisible();
  const row = page.getByTestId(`settle-row-${splitOrder}-LOAN`);
  await expect(row).toContainText('•••• 1234');
  await expect(row).toContainText('Awaiting');
  // Resolve the unknown loan as booked by Azania (references from the bank's check).
  const unknown = page.getByTestId(`unknown-${unknownOrder}`);
  await unknown.getByLabel('Loan ID').fill('AZLN-CHECKED-1');
  await unknown.getByLabel('CBS reference').fill('CBS-CHECKED-1');
  await unknown.getByRole('button', { name: 'Booked by Azania' }).click();
  // Resolved: the card leaves the 'Needs bank check' list.
  await expect(page.getByTestId(`unknown-${unknownOrder}`)).toHaveCount(0);
  // Mark the whole batch day settled.
  const batch = page.locator('[data-testid^=batch-]').filter({ has: page.getByTestId(`settle-row-${splitOrder}-LOAN`) });
  await batch.getByLabel('Bank transfer reference').fill('AZ-TRF-0001');
  await batch.getByRole('button', { name: 'Mark batch settled' }).click();
  await expect.poll(async () => (await db.loanSettlement.findFirstOrThrow({ where: { loan: { order: { number: splitOrder } }, kind: 'LOAN' } })).status).toBe('SETTLED');
  await page.reload();
  await expect(page.getByTestId(`settle-row-${splitOrder}-LOAN`)).toContainText('Settled');
  await expect(page.getByTestId(`settle-row-${splitOrder}-LOAN`)).toContainText('AZ-TRF-0001');
  const s = await db.loanSettlement.findFirstOrThrow({ where: { loan: { order: { number: splitOrder } }, kind: 'LOAN' } });
  expect(s).toMatchObject({ status: 'SETTLED', bankTransferRef: 'AZ-TRF-0001' });
  const u = await db.advanceLoan.findFirstOrThrow({ where: { order: { number: unknownOrder } }, include: { order: true } });
  expect(u.status).toBe('COMPLETED');
  expect(u.order.status).toBe('approved');
  expect(await db.staffTask.count({ where: { entityId: unknownOrder, kind: 'loan.unknown', status: 'open' } })).toBe(0);
  expect(await db.auditLog.count({ where: { action: 'settlement.batch_settled' } })).toBeGreaterThan(0);
});

test('cancel before dispatch (draft policy): loan reversal due, netted in the ledger, Finance task', async ({ page }) => {
  test.skip(!unknownOrder, 'needs the purchase above');
  await signInOwner(page);
  await page.goto(`/admin/orders?q=${unknownOrder}`);
  const detail = page.getByRole('complementary', { name: `Order ${unknownOrder}` });
  await expect(detail).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await detail.getByRole('button', { name: 'Cancel order' }).click();
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { number: unknownOrder } })).status).toBe('cancelled');
  const l = await db.advanceLoan.findFirstOrThrow({ where: { order: { number: unknownOrder } }, include: { settlements: true, order: { include: { payments: true } } } });
  expect(l.status).toBe('REVERSAL_DUE');
  expect(l.settlements.find((x) => x.kind === 'REVERSAL')).toMatchObject({ amount: -l.amount, status: 'AWAITING' });
  expect(l.order.payments.filter((p) => p.method === 'cash').every((p) => p.status !== 'captured')).toBe(true);
  expect(await db.staffTask.count({ where: { entityId: unknownOrder, kind: 'loan.reversal', status: 'open' } })).toBe(1);
  await page.goto('/admin/settlements');
  const rev = page.getByTestId(`settle-row-${unknownOrder}-REVERSAL`);
  await expect(rev).toContainText('Reversal');
  await rev.getByLabel('Reference').fill('NET-AZ-TRF-0002');
  await rev.getByRole('button', { name: 'Reversed' }).click();
  await expect.poll(async () => (await db.advanceLoan.findFirstOrThrow({ where: { order: { number: unknownOrder } } })).status).toBe('REVERSED');
});

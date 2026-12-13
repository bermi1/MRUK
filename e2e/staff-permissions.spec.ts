import { expect, test } from './fixtures';
import { db, staffSignIn } from './staff';

const OWNER = 'bernard@bermitechs.com';
const FINANCE = 'finance@mruk.co.tz';

async function clearOverrides() {
  const c = db();
  await c.staffUser.update({ where: { email: FINANCE }, data: { grantPermissions: [], revokePermissions: [] } });
  await c.$disconnect();
}

test('owner removes and adds a permission for one finance user; their nav and pages follow', async ({ page, browser, baseURL }) => {
  await clearOverrides();
  const finance = await (await browser.newContext({ baseURL })).newPage();
  try {
    // Before: Finance has the Pay Later loans page, not the website CMS.
    await staffSignIn(finance, FINANCE);
    await expect(finance.locator('a.ad-nav[href="/admin/loans"]')).toHaveCount(1);
    await expect(finance.locator('a.ad-nav[href="/admin/cms"]')).toHaveCount(0);

    await staffSignIn(page, OWNER);
    await page.goto('/admin/settings');
    const row = page.locator('tr', { hasText: FINANCE });
    await row.getByText('Manage', { exact: true }).click();
    await row.getByText('Permissions', { exact: true }).click();
    const form = row.getByRole('form', { name: /^Permissions for/ });
    // From the role: ticked. Remove one, add one.
    await expect(form.getByRole('checkbox', { name: 'Pay Later loans dashboard' })).toBeChecked();
    await form.getByRole('checkbox', { name: 'Pay Later loans dashboard' }).uncheck();
    await form.getByRole('checkbox', { name: 'Website CMS', exact: true }).check();
    await form.getByRole('button', { name: 'Save permissions' }).click();
    await expect(form.getByText('Permissions saved')).toBeVisible();
    await page.reload();
    await expect(page.locator('tr', { hasText: FINANCE }).getByTestId('perm-summary')).toHaveText('Role: Finance + 1 added, 1 removed');

    // The change is audited with who, whom and what.
    const c = db();
    const u = await c.staffUser.findUniqueOrThrow({ where: { email: FINANCE } });
    const log = await c.auditLog.findFirst({ where: { action: 'staff.permissions', entityId: u.id }, orderBy: { at: 'desc' } });
    await c.$disconnect();
    expect(log?.actor).toBe(OWNER);
    expect(log?.diff).toMatchObject({ added: ['cms'], removed: ['loans'] });

    // Finance on their next request: loses Pay Later loans, gains the CMS.
    await finance.goto('/admin');
    await expect(finance.locator('a.ad-nav[href="/admin/loans"]')).toHaveCount(0);
    await expect(finance.locator('a.ad-nav[href="/admin/cms"]')).toHaveCount(1);
    await finance.goto('/admin/loans');
    await expect(finance.getByRole('heading', { name: 'No access' })).toBeVisible();
    await finance.goto('/admin/cms');
    await expect(finance.getByRole('heading', { name: 'No access' })).toHaveCount(0);
  } finally {
    await finance.context().close();
    await clearOverrides();
  }
});

// Security check 2026-12 (SC-03): a staff manager who is not full-access cannot take over an Admin account.
test('a staff manager without full access cannot set a temporary password on an Admin', async ({ browser, baseURL }) => {
  const c = db();
  await c.staffUser.update({ where: { email: FINANCE }, data: { grantPermissions: ['settings'], revokePermissions: [] } });
  const before = (await c.staffUser.findUniqueOrThrow({ where: { email: OWNER } })).passwordHash;
  await c.$disconnect();
  const page = await (await browser.newContext({ baseURL })).newPage();
  try {
    await staffSignIn(page, FINANCE);
    await page.goto('/admin/settings');
    const row = page.locator('tr', { hasText: OWNER });
    await row.getByText('Manage', { exact: true }).click();
    page.once('dialog', (d) => void d.accept());
    await row.getByRole('button', { name: 'Set temporary password' }).click();
    await expect(row.getByText('Only an Admin can manage full-access accounts')).toBeVisible();
  } finally {
    await page.context().close();
    const d = db();
    await d.staffUser.update({ where: { email: FINANCE }, data: { grantPermissions: [], revokePermissions: [] } });
    const after = (await d.staffUser.findUniqueOrThrow({ where: { email: OWNER } })).passwordHash;
    await d.$disconnect();
    expect(after).toBe(before);
  }
});

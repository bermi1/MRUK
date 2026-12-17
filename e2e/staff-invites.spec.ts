import { authenticator } from 'otplib';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { db, staffSignIn } from './staff';

const OWNER = 'bernard@bermitechs.com';
const PASSWORD = 'Karibu-Timu-2026!';
const nav = (p: Page, href: string) => p.locator(`a.ad-nav[href="${href}"]`);

/** Owner creates an invite link in Settings › Admin users and returns it. */
async function invite(page: Page, name: string, opts: { email?: string; role?: string; later?: boolean }): Promise<string> {
  await page.goto('/admin/settings');
  await page.getByText('+ Invite by link', { exact: true }).click();
  const form = page.getByRole('form', { name: 'Invite by link' });
  await form.locator('input[name=name]').fill(name);
  if (opts.email) await form.locator('input[name=email]').fill(opts.email);
  if (opts.role) await form.locator(`input[name=roles][value="${opts.role}"]`).check();
  if (opts.later) await form.getByLabel(/Assign later/).check();
  await form.getByRole('button', { name: 'Create invite link' }).click();
  const link = page.getByTestId('invite-link');
  await expect(link).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  return (await link.inputValue()).replace(/^https?:\/\/[^/]+/, '');
}

/** The invited person opens the link, creates the account and (when required) sets up the authenticator. */
async function join(p: Page, path: string, email: string) {
  await p.goto(path);
  const form = p.getByRole('form', { name: 'Create your staff account' });
  const mail = form.locator('input[name=email]');
  if ((await mail.getAttribute('readonly')) === null) await mail.fill(email);
  else await expect(mail).toHaveValue(email);
  await form.locator('input[name=password]').fill(PASSWORD);
  await form.locator('input[name=confirm]').fill(PASSWORD);
  await form.getByRole('button', { name: 'Create account' }).click();
  const enrol = p.getByTestId('totp-secret');
  await expect(enrol.or(p.locator('.ad-shell'))).toBeVisible();
  if (await enrol.isVisible()) {
    await p.fill('input[name=code]', authenticator.generate((await enrol.textContent())!.trim()));
    await p.getByRole('button', { name: 'Verify and finish' }).click();
  }
  await p.waitForURL((u) => u.pathname === '/admin');
}

test('staff join by invite link with a role pack or "assign later"; packs are created and edited in Settings', async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const packName = `Delivery desk ${run}`;
  const packId = `custom-delivery-desk-${run}`;
  const emailA = `invite-a-${run}@mruk.co.tz`;
  const emailB = `invite-b-${run}@mruk.co.tz`;
  const a = await (await browser.newContext({ baseURL })).newPage();
  const b = await (await browser.newContext({ baseURL })).newPage();
  try {
    await staffSignIn(page, OWNER);

    // (c) New role pack: dashboard + orders.
    await page.goto('/admin/settings');
    await page.getByText('+ New role', { exact: true }).click();
    const packForm = page.getByRole('form', { name: 'New role' });
    await packForm.locator('input[name=name]').fill(packName);
    await packForm.locator('input[name=description]').fill('Calls customers about deliveries');
    await packForm.getByRole('checkbox', { name: 'Orders', exact: true }).check();
    await packForm.getByRole('button', { name: 'Create role' }).click();
    await expect(packForm.getByText(/created/)).toBeVisible();

    // Invite with that pack → a new browser joins → sees only that pack's menus.
    const linkA = await invite(page, 'Asha Invited', { email: emailA, role: packId });
    await join(a, linkA, emailA);
    await expect(nav(a, '/admin')).toHaveCount(1);
    await expect(nav(a, '/admin/orders')).toHaveCount(1);
    await expect(nav(a, '/admin/customers')).toHaveCount(0);
    await expect(nav(a, '/admin/settings')).toHaveCount(0);
    await expect(nav(a, '/admin/products')).toHaveCount(0);

    // The link works once.
    await b.goto(linkA);
    await expect(b.getByTestId('join-invalid')).toBeVisible();

    // (c) Edit the pack: rename and add Customers → the holder's menu follows on the next page.
    await page.goto('/admin/settings');
    await page.getByText(`Edit ${packName}`, { exact: true }).click();
    const edit = page.getByRole('form', { name: `Edit role ${packName}` });
    await edit.locator('input[name=name]').fill(`${packName} plus`);
    await edit.getByRole('checkbox', { name: 'Customers', exact: true }).check();
    await edit.getByRole('button', { name: 'Save role' }).click();
    await expect(edit.getByText(/Role saved/)).toBeVisible();
    await a.reload();
    await expect(nav(a, '/admin/customers')).toHaveCount(1);
    await expect(a.locator('.ad-me small')).toContainText(`${packName} plus`);

    // "Assign later": joins with no access, then (a) an Admin assigns a pack in Manage.
    const linkB = await invite(page, 'Baraka Later', { later: true });
    await join(b, linkB, emailB);
    await expect(b.getByTestId('awaiting-role')).toBeVisible();
    await expect(nav(b, '/admin/orders')).toHaveCount(0);
    await page.goto('/admin/settings');
    await expect(page.getByTestId('awaiting-role')).toBeVisible();
    const row = page.locator('tr', { hasText: emailB });
    await row.getByText('Manage', { exact: true }).click();
    const manage = row.getByRole('form', { name: /^Manage / });
    await manage.locator('input[name=roles][value=support]').check();
    await manage.getByRole('button', { name: 'Save' }).click();
    await expect(manage.getByText('Saved')).toBeVisible();
    await b.reload();
    await expect(nav(b, '/admin/tickets')).toHaveCount(1);
    await expect(nav(b, '/admin/settings')).toHaveCount(0);

    // Revoked and expired links are refused.
    const linkR = await invite(page, 'Revoked Person', { later: true });
    page.once('dialog', (d) => d.accept());
    await page.reload();
    await page.getByText(/^Invite links \(/).click();
    const pendingRow = page.getByTestId('invites').locator('tr', { hasText: 'Revoked Person' }).first();
    await pendingRow.getByRole('button', { name: 'Revoke' }).click();
    // The row flips to "Revoked" and its button goes away, so the transient message is not asserted.
    await expect(page.getByTestId('invites').locator('tr', { hasText: 'Revoked Person' }).first()).toContainText('Revoked');
    const fresh = await (await browser.newContext({ baseURL })).newPage();
    await fresh.goto(linkR);
    await expect(fresh.getByTestId('join-invalid')).toBeVisible();

    const linkE = await invite(page, 'Expired Person', { later: true });
    const c = db();
    await c.staffInvite.updateMany({ where: { name: 'Expired Person', usedAt: null, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await fresh.goto(linkE);
    await expect(fresh.getByTestId('join-invalid')).toBeVisible();
    await fresh.context().close();

    // Audited.
    const actions = (await c.auditLog.findMany({ where: { OR: [{ action: { startsWith: 'staff.invite' } }, { action: { startsWith: 'role.' } }], at: { gt: new Date(Date.now() - 10 * 60_000) } }, select: { action: true } })).map((x) => x.action);
    await c.$disconnect();
    for (const x of ['role.create', 'role.update', 'staff.invite.create', 'staff.invite.accept', 'staff.invite.revoke']) expect(actions).toContain(x);
  } finally {
    await a.context().close();
    await b.context().close();
    const c = db();
    const ids = (await c.staffUser.findMany({ where: { email: { in: [emailA, emailB] } }, select: { id: true } })).map((u) => u.id);
    await c.session.deleteMany({ where: { staffId: { in: ids } } });
    await c.staffTask.updateMany({ where: { assigneeId: { in: ids } }, data: { assigneeId: null } });
    await c.staffUser.deleteMany({ where: { id: { in: ids } } });
    await c.staffInvite.deleteMany({ where: { name: { in: ['Asha Invited', 'Baraka Later', 'Revoked Person', 'Expired Person'] } } });
    await c.role.deleteMany({ where: { id: packId } });
    await c.$disconnect();
  }
});

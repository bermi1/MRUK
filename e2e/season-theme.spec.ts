import { PrismaClient } from '@prisma/client';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { DB_URL, signInOwner } from './paylater';

/** Flip Settings › Seasonal theme for Mr UK (confirm dialog) and wait for the new state. */
async function setChristmas(page: Page, on: boolean) {
  await page.goto('/admin/settings');
  const row = page.getByTestId('season-mruk');
  if ((await row.getAttribute('data-state')) === (on ? 'on' : 'off')) return;
  page.once('dialog', (d) => void d.accept());
  await row.getByRole('button', { name: on ? /Turn on/ : /Turn off/ }).click();
  await expect(row).toHaveAttribute('data-state', on ? 'on' : 'off');
}

async function lastSeasonAudit(): Promise<string | undefined> {
  const db = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    return (await db.auditLog.findFirst({ where: { entity: 'Setting', entityId: 'season.mruk' }, orderBy: { at: 'desc' } }))?.action;
  } finally {
    await db.$disconnect();
  }
}

test('admin switches the Mr UK Christmas theme on (festive marker and logo mark on the store, audit-logged) and off again (gone)', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  await signInOwner(page);
  const ctx = await browser.newContext({ baseURL });
  const store = await ctx.newPage();
  const root = store.locator('.brand-root');
  try {
    await setChristmas(page, false);
    await store.goto('/mruk');
    await expect(root).not.toHaveAttribute('data-season', /.+/);
    await expect(store.getByTestId('season-mark')).toHaveCount(0);

    await setChristmas(page, true);
    expect(await lastSeasonAudit()).toBe('season.christmas.on');
    await store.goto('/mruk');
    await expect(root).toHaveAttribute('data-season', 'christmas');
    await expect(store.locator('.mu-logo').getByTestId('season-mark')).toBeVisible();
    await expect(store.getByTestId('mruk-film')).toContainText(/Raha Nyumbani · Christmas/i);
    // Skywood is untouched.
    await store.goto('/skywood');
    await expect(root).not.toHaveAttribute('data-season', /.+/);

    await setChristmas(page, false);
    expect(await lastSeasonAudit()).toBe('season.christmas.off');
    await store.goto('/mruk');
    await expect(root).not.toHaveAttribute('data-season', /.+/);
    await expect(store.getByTestId('season-mark')).toHaveCount(0);
  } finally {
    await setChristmas(page, false).catch(() => undefined);
    await ctx.close();
  }
});

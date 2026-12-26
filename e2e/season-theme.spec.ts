import { PrismaClient } from '@prisma/client';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { DB_URL, signInOwner } from './paylater';

type B = 'mruk' | 'skywood';

/** Flip Settings › Seasonal theme for one brand (confirm dialog) and wait for the new state. */
async function setChristmas(page: Page, on: boolean, brand: B = 'mruk') {
  await page.goto('/admin/settings');
  const row = page.getByTestId(`season-${brand}`);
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
    await setChristmas(page, false, 'skywood');
    await store.goto('/mruk');
    await expect(root).not.toHaveAttribute('data-season', /.+/);
    await expect(store.getByTestId('season-mark')).toHaveCount(0);

    await setChristmas(page, true);
    expect(await lastSeasonAudit()).toBe('season.christmas.on');
    await store.goto('/mruk');
    await expect(root).toHaveAttribute('data-season', 'christmas');
    await expect(store.locator('.mu-logo').getByTestId('season-mark')).toBeVisible();
    await expect(store.getByTestId('mruk-film')).toContainText(/Raha Nyumbani · Christmas/i);
    await expect(store.getByTestId('mruk-film').locator('img').first()).toHaveAttribute('src', '/video/mruk-christmas-film.webp');
    await expect(store.getByTestId('season-garland')).toBeVisible();
    await expect(store.getByTestId('gift-guide')).toContainText('Merry Christmas');
    // Skywood is untouched until its own switch is on.
    await store.goto('/skywood');
    await expect(root).not.toHaveAttribute('data-season', /.+/);

    await setChristmas(page, false);
    expect(await lastSeasonAudit()).toBe('season.christmas.off');
    await store.goto('/mruk');
    await expect(root).not.toHaveAttribute('data-season', /.+/);
    await expect(store.getByTestId('season-mark')).toHaveCount(0);
    // The Christmas film leaves with the theme: the everyday kitchen film is back.
    await expect(store.getByTestId('mruk-film').locator('img').first()).toHaveAttribute('src', '/video/mruk-kitchen-film.webp');
  } finally {
    await setChristmas(page, false).catch(() => undefined);
    await ctx.close();
  }
});

test('Skywood has its own Christmas switch (hat, garland and gift guide), and both stores show the call centre number', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  await signInOwner(page);
  const ctx = await browser.newContext({ baseURL });
  const store = await ctx.newPage();
  try {
    await setChristmas(page, true, 'skywood');
    await store.goto('/skywood');
    await expect(store.locator('.brand-root')).toHaveAttribute('data-season', 'christmas');
    await expect(store.locator('.sw-logo').getByTestId('season-mark')).toBeVisible();
    await expect(store.getByTestId('season-garland')).toBeVisible();
    await expect(store.getByTestId('gift-guide').locator('.xm-gift')).toHaveCount(4);
    // Christmas music: silent until tapped, then plays and stops.
    const music = store.getByTestId('season-music');
    const time = () => store.locator('audio').evaluate((x: HTMLAudioElement) => (x.paused ? 0 : x.currentTime));
    expect(await time()).toBe(0);
    await expect(music).toHaveText('Christmas music');
    await music.click();
    await expect.poll(time).toBeGreaterThan(0.2);
    await store.locator('audio').evaluate((x: HTMLAudioElement) => { x.currentTime = x.duration - 0.3; });
    await expect.poll(() => store.locator('audio').evaluate((x: HTMLAudioElement) => (x.paused ? '' : x.currentSrc))).toContain('we-wish-you');
    await music.click();
    await expect(music).toHaveText('Christmas music');
    expect(await time()).toBe(0);
    for (const b of ['mruk', 'skywood']) {
      await store.goto(`/${b}/support`);
      for (const scope of ['#main', 'footer']) await expect(store.locator(`${scope} a[href="tel:+255741737373"]`)).toBeVisible();
    }
  } finally {
    await setChristmas(page, false, 'skywood').catch(() => undefined);
    await ctx.close();
  }
});

test('Christmas songs are served on the single-brand domains (not rewritten to a store page)', async ({ request }) => {
  for (const song of ['jingle-bells', 'we-wish-you']) {
    const res = await request.get(`/audio/${song}.mp3`, { headers: { host: 'shop.skywood.co.tz' } });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('audio/mpeg');
  }
});

test('the Mr UK Christmas film starts silent, plays its song on a tap, and never plays over the Christmas music', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  await signInOwner(page);
  const ctx = await browser.newContext({ baseURL });
  const store = await ctx.newPage();
  try {
    await setChristmas(page, true);
    await store.goto('/mruk');
    const film = store.getByTestId('mruk-film').locator('video');
    const muted = () => film.evaluate((v: HTMLVideoElement) => v.muted);
    const sound = store.getByTestId('film-sound');
    await expect(sound).toBeVisible();
    expect(await muted()).toBe(true);
    await sound.click();
    await expect.poll(muted).toBe(false);
    // Still on after the film has run for a while (progress updates re-render the hero).
    await store.waitForTimeout(1200);
    expect(await muted()).toBe(false);
    await store.getByTestId('season-music').click();
    await expect.poll(muted).toBe(true);
    await sound.click();
    await expect.poll(muted).toBe(false);
    await expect.poll(() => store.locator('audio').first().evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
    await store.evaluate(() => window.scrollTo(0, 4000));
    await expect.poll(muted).toBe(true);
  } finally {
    await setChristmas(page, false).catch(() => undefined);
    await ctx.close();
  }
});

test('the Mr UK offer banner never leaves an empty picture space', async ({ page }) => {
  await page.goto('/mruk');
  const banner = page.getByTestId('offer-banner');
  await banner.scrollIntoViewIfNeeded();
  if (await banner.evaluate((el) => el.classList.contains('is-text'))) await expect(banner.locator('.mv7-offer-img')).toHaveCount(0);
  else await expect(banner.locator('.mv7-offer-img img').first()).toBeVisible();
});

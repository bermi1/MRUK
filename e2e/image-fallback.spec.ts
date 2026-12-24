import { expect, test } from '@playwright/test';

// The service worker would answer some photos itself, before the fake refusal below.
test.use({ serviceWorkers: 'block' });

/** Vercel answers 402 for new photos once the plan's image allowance is used: the original file must show instead. */
for (const path of ['/skywood', '/skywood/c/music', '/mruk/c/kitchen']) {
  test(`photos fall back to the original file when the optimiser refuses (${path})`, async ({ page }) => {
    let refused = 0;
    await page.route('**/_next/image**', (r) => {
      refused++;
      return r.fulfill({ status: 402, body: 'payment required' });
    });
    await page.goto(path);
    const photos = page.locator('.pimg img, .xm-gift-art img');
    await photos.first().scrollIntoViewIfNeeded();
    await expect.poll(() => photos.first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && !i.currentSrc.includes('/_next/image'))).toBe(true);
    expect(refused).toBeGreaterThan(0);
  });
}

/** The refusal can land before, during or after the page becomes interactive: the photo must survive every time. */
test('gift photos survive a refusal at any moment of page start-up', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  await Promise.all(
    [0, 60, 120, 180, 240, 300, 400, 600, 900].map(async (delay) => {
      const ctx = await browser.newContext({ baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.route('**/_next/image**', async (r) => {
        await new Promise((done) => setTimeout(done, delay));
        await r.fulfill({ status: 402, body: 'payment required' }).catch(() => undefined);
      });
      await page.goto('/skywood', { waitUntil: 'commit' });
      const cards = page.locator('.xm-gift-art');
      await expect(cards).toHaveCount(4);
      await cards.nth(1).scrollIntoViewIfNeeded();
      await expect.poll(() => cards.nth(1).evaluate((c) => c.querySelector('img')?.naturalWidth ?? 0), { message: `refused after ${delay} ms` }).toBeGreaterThan(0);
      await page.waitForTimeout(1500);
      expect(await cards.nth(1).evaluate((c) => c.querySelector('img')?.naturalWidth ?? 0)).toBeGreaterThan(0);
      await ctx.close();
    }),
  );
});

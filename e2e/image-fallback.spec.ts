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

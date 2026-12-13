import { expect, test } from './fixtures';
import { db, staffSignIn } from './staff';

/**
 * Photographed products without a price are shown with "Price coming soon" and an Ask on WhatsApp action, can never be
 * bought (not even with a crafted server-action call), and turn into normal buyable products the moment a price is set.
 */
let pid = '';
let model = '';
let name = '';

test.beforeAll(async () => {
  const c = db();
  const p = await c.product.findFirstOrThrow({ where: { brandKey: 'mruk', hidden: false, price: 0, images: { isEmpty: false }, features: { isEmpty: false } }, orderBy: { id: 'asc' } });
  pid = p.id;
  model = p.model;
  name = p.name;
  await c.product.update({ where: { id: pid }, data: { price: 0, stock: 5 } });
  await c.$disconnect();
});
test.afterAll(async () => {
  const c = db();
  await c.product.update({ where: { id: pid }, data: { price: 0, stock: 0 } });
  await c.$disconnect();
});

test('an unpriced photographed product is shown, cannot be bought, and becomes buyable once priced', async ({ page }) => {
  // Visible on the shop grid and the product page, with the label and the WhatsApp action, no price or buy buttons.
  await page.goto(`/mruk/shop?n=50`);
  const tile = page.locator(`a[href="/mruk/p/${pid}"]`).first().locator('xpath=ancestor::*[contains(@class,"pc")][1]');
  await expect(tile.getByTestId('price-soon')).toContainText('Price coming soon');
  await expect(tile).not.toContainText('TZS');
  await page.goto(`/mruk/p/${pid}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.getByTestId('price-soon')).toContainText('Price coming soon');
  const ask = page.getByTestId('price-ask');
  await expect(ask).toHaveAttribute('href', new RegExp(`^https://wa\\.me/\\d+\\?text=${encodeURIComponent(`Hello Mr UK, please share the price of ${model} ${name}`).replace(/[()]/g, '\\$&')}`));
  await expect(page.getByTestId('pdp-price')).toHaveCount(0);
  await expect(page.getByTestId('buy-now')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add to cart' })).toHaveCount(0);
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.join('')).not.toContain('"price"');
  expect(await (await page.request.get('/sitemap.xml')).text()).toContain(`/p/${pid}`);

  // A crafted add-to-cart call (replaying the real action with this product's id) is refused server-side.
  await page.goto('/mruk/p/mruk-uk-f275-58-5di0wd');
  const seen: { headers: Record<string, string>; body: string }[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.headers()['next-action']) seen.push({ headers: r.headers(), body: r.postData() ?? '' });
  });
  const buy = page.getByRole('button', { name: 'Add to cart' });
  if (await buy.count()) {
    await buy.click();
    await expect.poll(() => seen.length).toBeGreaterThan(0);
    const a = seen.find((s) => s.body.includes('mruk-uk-f275-58-5di0wd'))!;
    expect(a).toBeTruthy();
    const res = await page.request.post('/mruk/p/mruk-uk-f275-58-5di0wd', { headers: a.headers, data: a.body.replace('mruk-uk-f275-58-5di0wd', pid) });
    expect(await res.text()).not.toContain('"ok":true');
  }
  await page.goto('/mruk/cart');
  await expect(page.locator(`[data-testid="cart-line"]`).filter({ hasText: name })).toHaveCount(0);

  // Staff set a price: the normal price and buying UI appear with no other change.
  await staffSignIn(page, 'bernard@bermitechs.com');
  await page.goto(`/admin/products?b=mruk&q=${encodeURIComponent(model)}`);
  const price = page.locator(`tr[data-product="${pid}"]`).getByLabel(/^Price of /);
  await price.fill('777,000');
  await price.press('Enter');
  const c = db();
  await expect.poll(async () => (await c.product.findUniqueOrThrow({ where: { id: pid } })).price).toBe(777_000);
  await c.$disconnect();
  await page.goto(`/mruk/p/${pid}`);
  await expect(page.getByTestId('pdp-price')).toContainText('777,000');
  await expect(page.getByTestId('price-soon')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page).toHaveURL(/\/mruk\/cart/);
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
});

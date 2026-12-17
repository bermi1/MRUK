import { expect, test } from './fixtures';
import { setPayLater } from './paylater';

// The mini app sells only on Pay Later, which is off by default: switch it on for both brands first.
test.beforeAll(async ({ browser }, info) => {
  await setPayLater(browser, info.project.use.baseURL!, { mruk: true, skywood: true });
});

// Mock bank: OTP 123456; account 0210000581234 has a limit of TZS 150,000.
test('Azania mini app purchase: Pay Later checkout (account, SMS code, 1/2/3 months, cash above the limit)', async ({ page }) => {
  await page.goto('/azania');
  await page.getByRole('button', { name: /Demo: sign in/ }).click();
  await expect(page.getByText('Pay Later by Azania Bank').first()).toBeVisible();
  await expect(page.getByText(/NIDA|Employer|net salary/i)).toHaveCount(0);
  await page.locator('.mn-card[aria-disabled="false"]').first().click();
  await page.getByRole('button', { name: /^Dar es Salaam/ }).click();
  await page.getByRole('button', { name: /Continue with Pay Later/ }).click();
  await expect(page).toHaveURL(/\/checkout\?method=salary_advance&az=1/);
  await page.locator('input[name=name]').fill('Neema Mushi');
  await page.locator('input[name=phone]').fill('+255 754 000 214');
  await page.locator('input[name=address]').fill('Plot 12, Mikocheni B, near the market');
  await page.getByTestId('consent').check();
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('paylater-step')).toBeVisible();
  await page.getByTestId('pl-account').fill('0210000581234');
  await page.getByTestId('pl-send-code').click();
  await page.getByTestId('pl-otp').fill('123456');
  await page.getByTestId('pl-verify').click();
  await expect(page.getByTestId('pl-limit')).toBeVisible();
  for (const m of [1, 2, 3]) await expect(page.getByTestId(`pl-tenor-${m}`)).toBeVisible();
  await page.getByTestId('pl-tenor-2').click();
  await page.getByTestId('pl-signature').fill('Neema Mushi');
  await page.getByTestId('pl-consent-0').check();
  await page.getByTestId('pl-consent-1').check();
  await page.getByTestId('pl-confirm').click();
  await expect(page).toHaveURL(/\/order\//, { timeout: 30_000 });
  await expect(page.getByTestId('loan-id')).toBeVisible();
  await expect(page.getByTestId('loan-outstanding')).toBeVisible();
});

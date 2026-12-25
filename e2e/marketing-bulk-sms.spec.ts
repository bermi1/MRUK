import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from './fixtures';
import { db, staffSignIn } from './staff';

/** SESSION_SECRET signs unsubscribe links; read it the way the app does (root .env), falling back to the dev default. */
function sessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = resolve(__dirname, '../.env');
  const m = existsSync(f) ? /^SESSION_SECRET="?([^"\n]*)"?/m.exec(readFileSync(f, 'utf8')) : null;
  return m?.[1] || 'dev-only-session-secret-change-me-0000000000';
}

/**
 * Marketing › Upload numbers: paste and CSV (ambiguous phone column), preview counts, consent,
 * send with the mock adapter, per-recipient status, opted-out number excluded, per-number unsubscribe.
 * Sends only inside the sending window (MARKETING_SEND_WINDOW, default 08–20 EAT); outside it the
 * campaign must be scheduled for the next window instead.
 */
test('marketing uploads numbers (paste and CSV), confirms consent and sends a bulk SMS; opted-out numbers are excluded', async ({ page }) => {
  const c = db();
  const tail = String(Date.now()).slice(-7);
  const local = (n: number) => `07${n}${tail}`; // 07 + 1 digit + 7 digits = 10 digits
  const e164 = (n: number) => `+2557${n}${tail}`;
  const [a, b, out] = [1, 2, 3];
  // A number that opted out earlier (suppression row, as written by the unsubscribe page or STOP).
  await c.subscriber.create({ data: { brandKey: 'mruk', phone: e164(out), source: 'unsubscribe', unsubscribedAt: new Date() } });
  await c.rateLimit.deleteMany({});
  const name = `E2E bulk SMS ${Date.now().toString(36)}`;

  await staffSignIn(page, 'bernard@bermitechs.com');
  await page.goto('/admin/marketing/new?b=mruk');
  await expect(page.getByTestId('sms-not-connected')).toContainText('SMS provider not connected — messages are not being delivered');
  await page.getByLabel('Campaign name (staff only)').fill(name);
  await page.getByLabel('Channel', { exact: true }).selectOption('sms');
  await page.getByLabel('Audience', { exact: true }).selectOption('upload');

  // 1a. Paste: duplicate, opted-out and invalid entries are reported.
  await page.getByLabel('Numbers', { exact: true }).fill(`${local(a)}, ${e164(a)}\n${local(out)}\nnot a number`);
  await page.getByRole('button', { name: 'Check numbers' }).click();
  const preview = page.getByTestId('upload-preview');
  await expect(preview).toContainText('1 valid number · 1 invalid · 1 duplicate removed · 1 opted out (excluded)');

  // 1b. CSV with two phone-like columns: the user picks the phone column.
  await page.getByLabel('Upload a CSV file').check();
  const alt = (i: number) => `06${i}${tail}`;
  const csv = ['Name,Phone,Alt phone', `Asha Mushi,${local(a)},${alt(1)}`, `Juma,+255 7${b}${tail},${alt(2)}`, `Dup,2557${b}${tail},${alt(3)}`, `Optout,${local(out)},${alt(4)}`, `Bad,12345,${alt(5)}`].join('\n');
  await page.getByLabel('CSV file', { exact: true }).setInputFiles({ name: 'xmas-list.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('Choose the phone column')).toBeVisible();
  await page.getByLabel('Phone column').selectOption({ label: 'Phone' });
  await expect(page.getByLabel('Name column')).toHaveValue('0');
  await expect(preview).toContainText('2 valid numbers · 1 invalid · 1 duplicate removed · 1 opted out (excluded)');
  await preview.getByText('Show invalid rows').click();
  await expect(preview.locator('tbody tr')).toContainText(['6']);
  await expect(page.getByTestId('audience-count')).toContainText('2 recipients · Uploaded numbers (CSV, 2)');

  // 2. Message with {name}, live segment counter, opt-out line in the preview, test send.
  await page.getByLabel('Message', { exact: true }).fill('Hi {name}, Christmas offers in all Mr UK stores this week.');
  await expect(page.getByTestId('campaign-preview')).toContainText('Mr UK: Hi Neema, Christmas offers');
  await expect(page.getByTestId('campaign-preview')).toContainText('Reply STOP to opt out');
  await expect(page.getByTestId('sms-segments')).toContainText(/\d+ characters · \d SMS/);
  await page.getByLabel('Test recipient').fill('0754 000 999');
  await page.getByRole('button', { name: 'Send test' }).click();
  await expect(page.getByText('Test message sent')).toBeVisible();

  // 3. Consent is required before sending.
  await page.getByRole('button', { name: 'Send now…' }).click();
  await expect(page.getByText('Tick the consent box in step 1 first.')).toBeVisible();
  await page.getByLabel('I confirm these people agreed to receive marketing SMS from Mr UK').check();
  await page.getByRole('button', { name: 'Send now…' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Send to 2 recipients');
  await dialog.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(page.getByTestId('campaign-name')).toContainText(name);

  const campaign = await c.campaign.findFirstOrThrow({ where: { name }, include: { sends: true } });
  const list = await c.recipientList.findUniqueOrThrow({ where: { campaignId: campaign.id }, include: { entries: true } });
  // Attestation stored on the list; numbers are not added as subscribers.
  expect(list).toMatchObject({ source: 'csv', fileName: 'xmas-list.csv', count: 2, consentBy: 'bernard@bermitechs.com' });
  expect(list.consentAt).not.toBeNull();
  expect(await c.subscriber.count({ where: { phone: { in: [e164(a), e164(b)] } } })).toBe(0);
  await expect(page.getByTestId('list-attestation')).toContainText('Consent confirmed by bernard@bermitechs.com');
  // Audit logs carry counts only, never numbers.
  const logs = await c.auditLog.findMany({ where: { action: { in: ['sms_list.upload', 'sms_list.attest'] }, actor: 'bernard@bermitechs.com' }, orderBy: { at: 'desc' }, take: 5 });
  expect(logs.some((l) => l.action === 'sms_list.attest' && l.entityId === list.id)).toBe(true);
  expect(JSON.stringify(logs)).not.toContain(tail);

  if (campaign.status === 'scheduled') {
    // Outside sending hours: nothing sent, waits for the next window.
    await expect(page.getByTestId('campaign-status')).toContainText('scheduled');
    expect(campaign.sends).toHaveLength(0);
    test.info().annotations.push({ type: 'note', description: 'Outside the sending window: verified scheduling only. Run with MARKETING_SEND_WINDOW=off to verify delivery.' });
    await c.$disconnect();
    return;
  }

  await expect(page.getByTestId('campaign-status')).toContainText('sent');
  const stats = page.getByTestId('campaign-stats');
  await expect(stats.locator('.ad-kpi').nth(0)).toContainText('2');
  await expect(stats.locator('.ad-kpi').nth(1)).toContainText('2');
  await expect(page.locator('tbody tr', { hasText: '•••' }).filter({ hasText: 'sent' })).toHaveCount(2);
  expect(campaign.sends.map((s) => s.status)).toEqual(['sent', 'sent']);
  expect(campaign.sends.every((s) => s.to.includes('•••'))).toBe(true);

  // Each uploaded number gets its own unsubscribe link; using it adds the number to the opt-out list.
  const entry = list.entries.find((e) => e.phone === e164(a))!;
  expect(entry.name).toBe('Asha Mushi');
  const t = `l.${entry.id}.${createHmac('sha256', sessionSecret()).update(`unsub:mruk:l:${entry.id}`).digest('base64url').slice(0, 32)}`;
  await page.goto(`/mruk/unsubscribe?t=${t}`);
  await page.getByRole('button', { name: 'Unsubscribe me' }).click();
  await expect(page.getByText('You will no longer receive Mr UK offers')).toBeVisible();
  expect((await c.subscriber.findFirstOrThrow({ where: { brandKey: 'mruk', phone: e164(a) } })).unsubscribedAt).not.toBeNull();
  await c.$disconnect();
});

test('the Christmas greeting link fills in the shop greeting, sent exactly as written in one SMS', async ({ page }) => {
  const c = db();
  const phone = `+25574${String(Date.now()).slice(-7)}`;
  await c.rateLimit.deleteMany({});
  await staffSignIn(page, 'bernard@bermitechs.com');
  await page.goto('/admin/marketing/new?b=skywood&t=christmas');
  const preview = page.getByTestId('campaign-preview');
  await expect(preview).toContainText('Skywood inakutakia Krismasi Njema!');
  await expect(preview).not.toContainText('STOP');
  await expect(page.getByTestId('sms-segments')).toContainText('· 1 SMS ·');
  // Changing the shop changes the greeting too.
  await page.getByLabel('Brand', { exact: true }).selectOption('mruk');
  await expect(preview).toContainText('Heri ya Krismasi kutoka Mr UK!');
  await page.getByLabel('Numbers', { exact: true }).fill(phone);
  await page.getByRole('button', { name: 'Check numbers' }).click();
  await expect(page.getByTestId('audience-count')).toContainText('1 recipient');
  await page.getByLabel('I confirm these people agreed to receive marketing SMS from Mr UK').check();
  await page.getByRole('button', { name: 'Send now…' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('SMS, 1 part each (1 SMS)');
  await page.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(page.getByTestId('campaign-name')).toContainText('Christmas greeting Mr UK');
  const saved = await c.campaign.findFirstOrThrow({ where: { name: 'Christmas greeting Mr UK' }, orderBy: { createdAt: 'desc' } });
  expect(saved.audience).toMatchObject({ type: 'upload', exact: true });
  await c.$disconnect();
});

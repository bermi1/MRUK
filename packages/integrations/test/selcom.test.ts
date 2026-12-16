import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { HttpSelcomCheckout, mapSelcomStatus, MockSelcomCheckout, selcomDigest, selcomFromEnv, selcomHeaders, selcomReady, selcomTimestamp, verifyWebhook, type SelcomLogEntry } from '../src';

const KEY = 'test-api-key';
const SECRET = 'test-api-secret';
const ok = (result: string, data: Record<string, unknown>[] = []) => new Response(JSON.stringify({ reference: 'R1', resultcode: '000', result, message: 'm', data }), { status: 200 });

function client(f: (url: string, init: RequestInit) => Promise<Response>, extra: Partial<ConstructorParameters<typeof HttpSelcomCheckout>[0]> = {}) {
  const logs: SelcomLogEntry[] = [];
  const c = new HttpSelcomCheckout({ baseUrl: 'https://selcom.example/', apiKey: KEY, apiSecret: SECRET, vendor: 'V1', fetch: f as typeof fetch, log: (e) => logs.push(e), now: () => new Date('2026-12-01T09:00:00Z'), ...extra });
  return { c, logs };
}

describe('signing', () => {
  it('matches an independently computed HMAC vector', () => {
    const ts = '2026-12-01T12:00:00+03:00';
    const fields = { vendor: 'V1', order_id: 'A1', amount: 5000 };
    const h = selcomHeaders(KEY, SECRET, fields, ts);
    const expected = createHmac('sha256', SECRET).update(`timestamp=${ts}&vendor=V1&order_id=A1&amount=5000`).digest('base64');
    expect(h.Digest).toBe(expected);
    expect(h['Signed-Fields']).toBe('vendor,order_id,amount');
  });
  it('builds all headers', () => {
    const h = selcomHeaders(KEY, SECRET, { order_id: 'A1' }, '2026-12-01T12:00:00+03:00');
    expect(h.Authorization).toBe(`SELCOM ${Buffer.from(KEY).toString('base64')}`);
    expect(h['Digest-Method']).toBe('HS256');
    expect(h.Timestamp).toBe('2026-12-01T12:00:00+03:00');
  });
  it('timestamp uses +03:00', () => {
    expect(selcomTimestamp(new Date('2026-12-01T09:00:00Z'))).toBe('2026-12-01T12:00:00+03:00');
  });
});

describe('routing', () => {
  it('goes direct without a gateway and adds no gateway header', async () => {
    const f = vi.fn(async () => ok('SUCCESS'));
    const { c } = client(f);
    await c.orderStatus('A1');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://selcom.example/v1/checkout/order-status?order_id=A1');
    expect((init.headers as Record<string, string>)['X-Gateway-Key']).toBeUndefined();
    expect(init.method).toBe('GET');
  });
  it('goes via the gateway with the key header', async () => {
    const f = vi.fn(async () => ok('SUCCESS'));
    const { c } = client(f, { gatewayUrl: 'https://gw.example/', gatewayKey: 'g'.repeat(32) });
    await c.cancelOrder('A1');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gw.example/selcom/v1/checkout/cancel-order?order_id=A1');
    expect((init.headers as Record<string, string>)['X-Gateway-Key']).toBe('g'.repeat(32));
    expect(init.method).toBe('DELETE');
  });
  it('requires a gateway key when a gateway is set', () => {
    expect(() => client(vi.fn(), { gatewayUrl: 'https://gw.example' })).toThrow(/GATEWAY_KEY/);
  });
  it('posts create-order with base64 webhook and never logs PII or secrets', async () => {
    const f = vi.fn(async () => ok('SUCCESS', [{ transid: 'T1', payment_status: 'PENDING' }]));
    const { c, logs } = client(f);
    const r = await c.createOrder({ orderId: 'A1', amount: 5000.4, buyerName: 'Asha M', buyerEmail: 'asha@example.com', buyerPhone: '255712345678', noOfItems: 2, webhookUrl: 'https://shop.example/hook' });
    expect(r).toMatchObject({ status: 'pending', transId: 'T1' });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ vendor: 'V1', currency: 'TZS', amount: 5000, webhook: Buffer.from('https://shop.example/hook').toString('base64') });
    const h = init.headers as Record<string, string>;
    expect(h['Signed-Fields']).toBe(Object.keys(body).join(','));
    const logged = JSON.stringify(logs);
    for (const s of [KEY, SECRET, 'asha@example.com', '255712345678']) expect(logged).not.toContain(s);
  });
  it('surfaces timeouts/network as errors, not retries', async () => {
    const f = vi.fn(async () => {
      throw new Error('down');
    });
    const { c } = client(f);
    await expect(c.orderStatus('A1')).rejects.toMatchObject({ code: 'network' });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('webhook', () => {
  const payload = { transid: 'T1', order_id: 'A1', reference: 'R1', result: 'SUCCESS', resultcode: '000', payment_status: 'COMPLETED' };
  const ts = '2026-12-01T12:00:00+03:00';
  const order = Object.keys(payload);
  const digest = selcomDigest(`timestamp=${ts}&` + order.map((k) => `${k}=${payload[k as keyof typeof payload]}`).join('&'), SECRET);
  it('accepts a good signature', () => {
    expect(verifyWebhook(SECRET, { timestamp: ts, digest, signedFields: order.join(',') }, payload)).toBe(true);
    expect(verifyWebhook(SECRET, { timestamp: ts, digest }, payload)).toBe(true);
  });
  it('rejects tampering, wrong secret and missing parts', () => {
    expect(verifyWebhook(SECRET, { timestamp: ts, digest }, { ...payload, order_id: 'A2' })).toBe(false);
    expect(verifyWebhook('other', { timestamp: ts, digest }, payload)).toBe(false);
    expect(verifyWebhook(SECRET, { timestamp: ts, digest: 'x' }, payload)).toBe(false);
    expect(verifyWebhook(SECRET, { timestamp: ts, digest: null }, payload)).toBe(false);
    expect(verifyWebhook(SECRET, { timestamp: ts, digest }, { transid: 'T1' })).toBe(false);
  });
});

describe('status mapping', () => {
  it('maps results', () => {
    expect(mapSelcomStatus('SUCCESS', 'COMPLETED')).toBe('paid');
    expect(mapSelcomStatus('SUCCESS', 'PENDING')).toBe('pending');
    expect(mapSelcomStatus('SUCCESS', 'CANCELLED')).toBe('cancelled');
    expect(mapSelcomStatus('SUCCESS', 'USERCANCELLED')).toBe('cancelled');
    expect(mapSelcomStatus('FAIL')).toBe('failed');
    expect(mapSelcomStatus('INPROGRESS')).toBe('poll');
    expect(mapSelcomStatus('AMBIGUOUS')).toBe('poll');
    expect(mapSelcomStatus('weird')).toBe('poll');
  });
  it('exposes INPROGRESS from the API as poll', async () => {
    const { c } = client(async () => ok('INPROGRESS'));
    await expect(c.walletPayment({ transId: 'T1', orderId: 'A1', msisdn: '255712345678' })).resolves.toMatchObject({ status: 'poll' });
  });
});

describe('production guard', () => {
  const live = { SELCOM_BASE_URL: 'https://s.example', SELCOM_API_KEY: 'k', SELCOM_API_SECRET: 's', SELCOM_VENDOR: 'v' };
  it('refuses the mock in production without DEMO_MODE', () => {
    expect(selcomReady({ NODE_ENV: 'production' })).toBe(false);
    expect(() => selcomFromEnv({ NODE_ENV: 'production' })).toThrow(/not configured/);
  });
  it('allows the mock in dev and in production demo mode', () => {
    expect(selcomFromEnv({ NODE_ENV: 'development' })).toBeInstanceOf(MockSelcomCheckout);
    expect(selcomFromEnv({ NODE_ENV: 'production', DEMO_MODE: 'true' })).toBeInstanceOf(MockSelcomCheckout);
  });
  it('uses live adapter when credentials exist', () => {
    expect(selcomFromEnv({ NODE_ENV: 'production', ...live })).toBeInstanceOf(HttpSelcomCheckout);
  });
});

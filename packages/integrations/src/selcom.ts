import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/**
 * Selcom Checkout API adapter (create order -> wallet push -> status / cancel).
 *
 * Selcom only accepts calls from a whitelisted fixed IP, so in production requests go through the
 * infra/gateway relay: `${SELCOM_GATEWAY_URL}/selcom<path>` with the X-Gateway-Key header.
 *
 * Security: the API key, secret, gateway key, buyer phone and buyer e-mail are NEVER logged. Logs carry
 * the operation, order id, outcome and duration only.
 */

// Status -----------------------------------------------------------------------------------

/**
 * paid: money received. failed: definitively not paid. cancelled: cancelled by us or the buyer.
 * pending: order exists, waiting for the buyer. poll: outcome unknown (INPROGRESS / AMBIGUOUS):
 * NEVER resend the request, call orderStatus after SELCOM_POLL_FIRST_DELAY_MS and then every SELCOM_POLL_INTERVAL_MS.
 */
export type SelcomStatus = 'paid' | 'failed' | 'cancelled' | 'pending' | 'poll';

export const SELCOM_POLL_FIRST_DELAY_MS = 3 * 60_000;
export const SELCOM_POLL_INTERVAL_MS = 3 * 60_000;

/**
 * Maps Selcom `result` + the order's `payment_status` to our status. Only payment_status COMPLETED is 'paid':
 * a bare SUCCESS just means the API call worked (order created, cancelled, fetched). Unknown is 'poll' (safe: never resend).
 */
export function mapSelcomStatus(result?: string, paymentStatus?: string): SelcomStatus {
  const ps = (paymentStatus ?? '').toUpperCase();
  if (ps === 'COMPLETED') return 'paid';
  if (ps === 'CANCELLED' || ps === 'USERCANCELLED' || ps === 'USERCANCELED') return 'cancelled';
  if (ps === 'REJECTED') return 'failed';
  const r = (result ?? '').toUpperCase();
  if (ps === 'PENDING' && r === 'SUCCESS') return 'pending';
  if (r === 'FAIL') return 'failed';
  return 'poll'; // INPROGRESS, AMBIGUOUS, SUCCESS without a payment status, anything unexpected
}

export class SelcomError extends Error {
  constructor(public readonly code: 'timeout' | 'network' | 'bad_response' | 'http_error' | 'rejected', public readonly httpStatus?: number) {
    super(`Selcom error: ${code}${httpStatus ? ` (${httpStatus})` : ''}`);
    this.name = 'SelcomError';
  }
}

// Contract ---------------------------------------------------------------------------------

export interface SelcomCreateOrder {
  orderId: string;
  /** Whole TZS. */
  amount: number;
  buyerName: string;
  buyerEmail: string;
  /** 255XXXXXXXXX */
  buyerPhone: string;
  noOfItems: number;
  /** Absolute URL Selcom calls on SUCCESS. Sent base64-encoded. */
  webhookUrl: string;
}

export interface SelcomOrderResult {
  status: SelcomStatus;
  /** Selcom reference (not secret). */
  reference?: string;
  /** Payment channel's transaction id (order-status, once completed). */
  transId?: string;
  message?: string;
}

export interface SelcomCheckout {
  readonly name: string;
  readonly live: boolean;
  createOrder(o: SelcomCreateOrder): Promise<SelcomOrderResult>;
  /** Pushes a USSD prompt to the buyer's wallet. `transId` is OUR unique id for this attempt (store it before calling). Never resend on `poll`. */
  walletPayment(r: { transId: string; orderId: string; msisdn: string }): Promise<SelcomOrderResult>;
  orderStatus(orderId: string): Promise<SelcomOrderResult>;
  cancelOrder(orderId: string): Promise<SelcomOrderResult>;
}

// Signing ----------------------------------------------------------------------------------

/** ISO 8601 with +03:00 (Africa/Dar_es_Salaam), e.g. 2026-12-01T12:00:00+03:00. */
export function selcomTimestamp(d = new Date()): string {
  return new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 19) + '+03:00';
}

export function selcomSigningString(timestamp: string, fields: Record<string, string | number>, order: string[]): string {
  return [`timestamp=${timestamp}`, ...order.map((k) => `${k}=${fields[k]}`)].join('&');
}

export function selcomDigest(signingString: string, apiSecret: string): string {
  return createHmac('sha256', apiSecret).update(signingString).digest('base64');
}

export function selcomHeaders(apiKey: string, apiSecret: string, fields: Record<string, string | number>, timestamp: string): Record<string, string> {
  const order = Object.keys(fields);
  return {
    Authorization: `SELCOM ${Buffer.from(apiKey).toString('base64')}`,
    Timestamp: timestamp,
    'Digest-Method': 'HS256',
    Digest: selcomDigest(selcomSigningString(timestamp, fields, order), apiSecret),
    'Signed-Fields': order.join(','),
  };
}

export const SELCOM_WEBHOOK_FIELDS = ['transid', 'order_id', 'reference', 'result', 'resultcode', 'payment_status'] as const;

/**
 * Verifies a Selcom webhook (sent only on SUCCESS). `headers` are the request's Timestamp and Digest
 * (Signed-Fields defaults to the documented list). Timing-safe compare; false on any malformed input.
 */
export function verifyWebhook(
  apiSecret: string,
  headers: { timestamp?: string | null; digest?: string | null; signedFields?: string | null },
  payload: Record<string, unknown>,
): boolean {
  const { timestamp, digest } = headers;
  if (!apiSecret || !timestamp || !digest) return false;
  const order = (headers.signedFields || SELCOM_WEBHOOK_FIELDS.join(',')).split(',').map((s) => s.trim());
  // Every field we act on must be covered by the signature.
  if (SELCOM_WEBHOOK_FIELDS.some((k) => !order.includes(k))) return false;
  const values: Record<string, string> = {};
  for (const k of order) {
    const v = payload[k];
    if (v === undefined || v === null) return false;
    values[k] = String(v);
  }
  const expected = Buffer.from(selcomDigest(selcomSigningString(timestamp, values, order), apiSecret));
  const given = Buffer.from(digest);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// HTTP implementation ----------------------------------------------------------------------

const respZ = z.object({
  reference: z.string().optional(),
  resultcode: z.union([z.string(), z.number()]).optional(),
  result: z.string(),
  message: z.string().optional(),
  data: z.array(z.record(z.unknown())).optional(),
});

export interface SelcomLogEntry {
  op: string;
  orderId: string;
  outcome: string;
  ms: number;
}

export interface HttpSelcomOptions {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  vendor: string;
  /** Relay (infra/gateway). When set, requests go to `${gatewayUrl}/selcom<path>`. */
  gatewayUrl?: string;
  gatewayKey?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  nodeEnv?: string;
  log?: (e: SelcomLogEntry) => void;
  now?: () => Date;
}

const defaultLog = (e: SelcomLogEntry) => console.info('[selcom]', JSON.stringify(e));

export class HttpSelcomCheckout implements SelcomCheckout {
  readonly name = 'Selcom Checkout API';
  readonly live = true;
  private readonly base: string;
  private readonly gateway?: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly log: (e: SelcomLogEntry) => void;
  private readonly now: () => Date;

  constructor(private readonly o: HttpSelcomOptions) {
    const devLike = o.nodeEnv === 'test' || o.nodeEnv === 'development';
    for (const u of [o.baseUrl, o.gatewayUrl].filter(Boolean) as string[]) {
      if (new URL(u).protocol !== 'https:' && !devLike) throw new Error('Selcom URLs must use https');
    }
    if (!o.apiKey || !o.apiSecret || !o.vendor) throw new Error('Selcom credentials are missing');
    if (o.gatewayUrl && !o.gatewayKey) throw new Error('SELCOM_GATEWAY_KEY is required when SELCOM_GATEWAY_URL is set');
    this.base = o.baseUrl.replace(/\/+$/, '');
    this.gateway = o.gatewayUrl?.replace(/\/+$/, '');
    this.timeoutMs = o.timeoutMs ?? 20_000;
    this.fetchFn = o.fetch ?? fetch;
    this.log = o.log ?? defaultLog;
    this.now = o.now ?? (() => new Date());
  }

  /** Full URL for an API path (e.g. /v1/checkout/order-status), via the gateway when configured. */
  url(path: string): string {
    return this.gateway ? `${this.gateway}/selcom${path}` : `${this.base}${path}`;
  }

  /** Headers for a request over `fields` (signed in object key order). */
  headers(fields: Record<string, string | number>, timestamp = selcomTimestamp(this.now())): Record<string, string> {
    const h: Record<string, string> = { accept: 'application/json', ...selcomHeaders(this.o.apiKey, this.o.apiSecret, fields, timestamp) };
    if (this.gateway) h['X-Gateway-Key'] = this.o.gatewayKey as string;
    return h;
  }

  private async call(op: string, orderId: string, method: 'POST' | 'GET' | 'DELETE', path: string, fields: Record<string, string | number>): Promise<SelcomOrderResult & { ok: boolean; hasPaymentStatus: boolean }> {
    const started = Date.now();
    const done = (outcome: string) => this.log({ op, orderId, outcome, ms: Date.now() - started });
    const headers = this.headers(fields);
    let url = this.url(path);
    let body: string | undefined;
    if (method === 'POST') {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(fields);
    } else {
      url += `?${new URLSearchParams(Object.entries(fields).map(([k, v]) => [k, String(v)]))}`;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchFn(url, { method, headers, body, signal: ctrl.signal, cache: 'no-store' });
    } catch {
      // The request may have reached Selcom: surface as an unknown outcome, never auto-retry.
      const code = ctrl.signal.aborted ? 'timeout' : 'network';
      done(code);
      throw new SelcomError(code);
    } finally {
      clearTimeout(timer);
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    const parsed = respZ.safeParse(json);
    if (!parsed.success) {
      done(`${res.status}:unparseable`);
      throw new SelcomError(res.status >= 400 ? 'http_error' : 'bad_response', res.status);
    }
    const d = parsed.data;
    const first = d.data?.[0] ?? {};
    const status = mapSelcomStatus(d.result, typeof first.payment_status === 'string' ? first.payment_status : undefined);
    done(`${res.status}:${d.result}`);
    return {
      ok: d.result.toUpperCase() === 'SUCCESS',
      hasPaymentStatus: typeof first.payment_status === 'string',
      status,
      reference: d.reference,
      transId: typeof first.transid === 'string' ? first.transid : undefined,
      message: d.message,
    };
  }

  async createOrder(o: SelcomCreateOrder): Promise<SelcomOrderResult> {
    const r = await this.call('create-order', o.orderId, 'POST', '/v1/checkout/create-order-minimal', {
      vendor: this.o.vendor,
      order_id: o.orderId,
      buyer_email: o.buyerEmail,
      buyer_name: o.buyerName,
      buyer_phone: o.buyerPhone,
      amount: Math.round(o.amount),
      currency: 'TZS',
      webhook: Buffer.from(o.webhookUrl).toString('base64'),
      no_of_items: o.noOfItems,
    });
    return { ...r, status: r.ok ? 'pending' : r.status };
  }

  walletPayment(r: { transId: string; orderId: string; msisdn: string }) {
    return this.call('wallet-payment', r.orderId, 'POST', '/v1/checkout/wallet-payment', { transid: r.transId, order_id: r.orderId, msisdn: r.msisdn });
  }

  async orderStatus(orderId: string): Promise<SelcomOrderResult> {
    const r = await this.call('order-status', orderId, 'GET', '/v1/checkout/order-status', { order_id: orderId });
    // A failed lookup says nothing about the payment: keep polling.
    return r.hasPaymentStatus ? r : { ...r, status: 'poll' };
  }

  async cancelOrder(orderId: string): Promise<SelcomOrderResult> {
    const r = await this.call('cancel-order', orderId, 'DELETE', '/v1/checkout/cancel-order', { order_id: orderId });
    // Selcom refuses to cancel a completed or expired order: check orderStatus rather than assume.
    return { ...r, status: r.ok ? 'cancelled' : 'poll' };
  }
}

// Mock -------------------------------------------------------------------------------------

/** MOCK: wallet payment succeeds, except msisdn 255700000001 (failed) and 255700000002 (INPROGRESS: poll). */
export class MockSelcomCheckout implements SelcomCheckout {
  readonly name = 'Selcom Checkout (mock)';
  readonly live = false;
  private readonly orders = new Map<string, SelcomStatus>();

  async createOrder(o: SelcomCreateOrder): Promise<SelcomOrderResult> {
    this.orders.set(o.orderId, 'pending');
    return { status: 'pending', reference: `MOCKREF${o.orderId}` };
  }
  async walletPayment(r: { transId: string; orderId: string; msisdn: string }): Promise<SelcomOrderResult> {
    const s: SelcomStatus = r.msisdn === '255700000001' ? 'failed' : r.msisdn === '255700000002' ? 'poll' : 'paid';
    this.orders.set(r.orderId, s);
    return { status: s === 'paid' ? 'poll' : s, reference: `MOCKREF${r.orderId}` }; // real flow: SUCCESS only means the push was sent
  }
  async orderStatus(orderId: string): Promise<SelcomOrderResult> {
    const s = this.orders.get(orderId);
    return { status: s === 'poll' ? 'paid' : (s ?? 'failed'), reference: `MOCKREF${orderId}` };
  }
  async cancelOrder(orderId: string): Promise<SelcomOrderResult> {
    this.orders.set(orderId, 'cancelled');
    return { status: 'cancelled' };
  }
}

/** True when live credentials exist, or the mock is allowed (not production, or DEMO_MODE=true). */
export function selcomReady(env: Record<string, string | undefined>): boolean {
  return selcomLive(env) || env.NODE_ENV !== 'production' || env.DEMO_MODE === 'true';
}

function selcomLive(env: Record<string, string | undefined>): boolean {
  return !!(env.SELCOM_BASE_URL && env.SELCOM_API_KEY && env.SELCOM_API_SECRET && env.SELCOM_VENDOR);
}

/** Live when base URL + key + secret + vendor are set; else the mock, which is refused in production unless DEMO_MODE=true. */
export function selcomFromEnv(env: Record<string, string | undefined>, opts: { log?: (e: SelcomLogEntry) => void } = {}): SelcomCheckout {
  if (selcomLive(env)) {
    return new HttpSelcomCheckout({
      baseUrl: env.SELCOM_BASE_URL as string,
      apiKey: env.SELCOM_API_KEY as string,
      apiSecret: env.SELCOM_API_SECRET as string,
      vendor: env.SELCOM_VENDOR as string,
      gatewayUrl: env.SELCOM_GATEWAY_URL || undefined,
      gatewayKey: env.SELCOM_GATEWAY_KEY || undefined,
      nodeEnv: env.NODE_ENV,
      log: opts.log,
    });
  }
  if (!selcomReady(env)) throw new Error('Selcom is not configured (no credentials and not a demo site).');
  return new MockSelcomCheckout();
}

/** SMS, WhatsApp and email. Mocks keep an in-memory outbox (visible in dev and e2e) and never log message bodies with PII in production. */
export interface OutboundMessage {
  channel: 'sms' | 'whatsapp' | 'email';
  subject?: string;
  to: string;
  /** SMS sender ID (e.g. "MRUK", "Skywood"). */
  from?: string;
  text: string;
  at: Date;
}

export interface SmsOptions {
  /** Alphanumeric sender ID registered with the gateway (3–11 characters). */
  sender?: string;
}

export interface Sms {
  /** Name shown in the admin ("mock", "textify"). */
  readonly name?: string;
  /** True only when messages really reach phones. */
  readonly live?: boolean;
  send(to: string, text: string, opts?: SmsOptions): Promise<{ id: string }>;
  /** Many messages in one request: all are accepted or none (throws SmsError). */
  sendMany(messages: { to: string; text: string }[], opts?: SmsOptions): Promise<{ ids: string[] }>;
  /** SMS credit left with the gateway, when it can tell. */
  balance(): Promise<number | null>;
}

export interface WhatsApp {
  send(to: string, text: string): Promise<{ id: string }>;
}

/** Marketing and transactional email (mock until an email provider is configured). */
export interface Email {
  send(to: string, subject: string, text: string): Promise<{ id: string }>;
}

const g = globalThis as unknown as { __btOutbox?: OutboundMessage[] };
export const outbox: OutboundMessage[] = (g.__btOutbox ??= []);

function push(m: OutboundMessage) {
  outbox.unshift(m);
  outbox.length = Math.min(outbox.length, 200);
  if (process.env.NODE_ENV !== 'production') console.info(`[${m.channel}:mock] to ${m.to.slice(0, 7)}••• (${m.text.length} chars)`);
}

export class MockSms implements Sms {
  readonly name = 'mock';
  readonly live = false;
  async send(to: string, text: string, opts?: SmsOptions) {
    push({ channel: 'sms', to, from: opts?.sender, text, at: new Date() });
    return { id: `sms_${Date.now().toString(36)}` };
  }
  async balance(): Promise<number | null> {
    return null;
  }
  async sendMany(messages: { to: string; text: string }[], opts?: SmsOptions) {
    return { ids: await Promise.all(messages.map(async (m) => (await this.send(m.to, m.text, opts)).id)) };
  }
}

/** Why the gateway refused: the account (key, sender name, balance), the numbers/text, or no clear answer. */
export type SmsErrorKind = 'account' | 'message' | 'unknown';
export class SmsError extends Error {
  constructor(
    message: string,
    readonly kind: SmsErrorKind,
  ) {
    super(message);
    this.name = 'SmsError';
  }
}

export const TEXTIFY_URL = 'https://portal.textify.africa/api/v1';
const TIMEOUT_MS = 15_000;

/**
 * Textify SMS gateway (https://docs.textify.africa). Chosen with SMS_ADAPTER=textify; live only with
 * SMS_API_KEY. One request creates all its messages or none. A request that gets no clear answer is
 * repeated once with the same Idempotency-Key, so nobody is messaged or charged twice.
 */
export class TextifySms implements Sms {
  readonly name = 'textify';
  readonly live: boolean;
  private readonly base: string;
  constructor(
    private readonly cfg: { url: string; key: string; sender: string },
    private readonly fetcher: typeof fetch = (...a) => fetch(...a),
  ) {
    this.live = !!cfg.key.trim();
    this.base = (cfg.url.trim() || TEXTIFY_URL).replace(/\/+$/, '').replace(/\/messages$/, '');
  }

  async send(to: string, text: string, opts?: SmsOptions): Promise<{ id: string }> {
    const { ids } = await this.sendMany([{ to, text }], opts);
    return { id: ids[0] ?? '' };
  }

  async sendMany(messages: { to: string; text: string }[], opts?: SmsOptions): Promise<{ ids: string[] }> {
    if (!this.live) throw new SmsError('Textify key is missing (SMS_API_KEY)', 'account');
    if (!messages.length) return { ids: [] };
    const sender = (opts?.sender || this.cfg.sender).trim();
    const body = JSON.stringify({ ...(sender ? { sender_name: sender } : {}), is_scheduled: false, messages: messages.map((m) => ({ receiver: m.to.replace(/^\+/, ''), content: m.text })) });
    const key = crypto.randomUUID();
    let r = await this.post(body, key);
    if (!r) r = await this.post(body, key);
    if (!r) throw new SmsError('No clear answer from Textify. Check the message list in the Textify portal before sending again', 'unknown');
    if (r.ok) return { ids: (r.data?.messages ?? []).map((m) => String(m.id ?? '')) };
    const why = (r.message || `error ${r.status}`).slice(0, 160);
    throw new SmsError(`Textify: ${why}`, r.error === 'validation_error' ? 'message' : 'account');
  }

  /** SMS credit left, or null when it cannot be read. */
  async balance(): Promise<number | null> {
    if (!this.live) return null;
    try {
      const res = await this.fetcher(`${this.base}/users/self/balance`, { headers: { Authorization: `Bearer ${this.cfg.key.trim()}` }, cache: 'no-store', signal: AbortSignal.timeout(4_000) });
      const j = (await res.json()) as { data?: { sms_balance?: unknown } };
      return res.ok && typeof j.data?.sms_balance === 'number' ? j.data.sms_balance : null;
    } catch {
      return null;
    }
  }

  /** null = no clear answer (timeout, dropped connection, 5xx, unreadable reply). */
  private async post(body: string, idempotencyKey: string) {
    try {
      const res = await this.fetcher(`${this.base}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.cfg.key.trim()}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body,
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status >= 500) return null;
      const j = (await res.json()) as { success?: boolean; message?: string; error?: string; data?: { messages?: { id?: string }[] } };
      return { ok: res.ok && j.success !== false, status: res.status, message: j.message, error: j.error, data: j.data };
    } catch {
      return null;
    }
  }
}

export class MockWhatsApp implements WhatsApp {
  async send(to: string, text: string) {
    push({ channel: 'whatsapp', to, text, at: new Date() });
    return { id: `wa_${Date.now().toString(36)}` };
  }
}

export class MockEmail implements Email {
  async send(to: string, subject: string, text: string) {
    push({ channel: 'email', to, subject, text, at: new Date() });
    return { id: `em_${Date.now().toString(36)}` };
  }
}

/** Latest message sent to a number (used by dev OTP display and e2e tests). */
export function lastMessageTo(to: string): OutboundMessage | undefined {
  return outbox.find((m) => m.to === to);
}

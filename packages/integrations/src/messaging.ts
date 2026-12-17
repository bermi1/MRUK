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
}

/**
 * TODO(textify): Textify SMS gateway (the client's provider). STUB: we do not have the API
 * documentation yet (endpoint, auth header, payload, sender-ID registration, delivery receipts,
 * inbound STOP). Chosen with SMS_ADAPTER=textify; every send fails clearly until implemented.
 * What we need from Textify: docs/integrations/SMS.md. Never put the API key in code.
 */
export class TextifySms implements Sms {
  readonly name = 'textify';
  readonly live = false;
  constructor(private readonly cfg: { url: string; key: string; sender: string }) {}
  async send(_to: string, _text: string, _opts?: SmsOptions): Promise<{ id: string }> {
    void this.cfg;
    throw new Error('Textify API details not configured');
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

import 'server-only';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { azaniaAdvanceFromEnv, type AzaniaAdvance, AnthropicAi, LocalStorage, SupabaseStorage, MockAi, MockAzaniaBank, MockEmail, MockSms, MockWhatsApp, TextifySms, UnconfiguredS3Storage, type Ai, type AzaniaBank, type Email, type Sms, type Storage, type WhatsApp } from '@bt/integrations';
import { env } from './env';

/**
 * Adapter registry. Every external service is chosen by configuration only
 * (CLAUDE.md rule 5): mock adapters until real credentials are provided.
 */
function notConfigured(name: string): never {
  throw new Error(`${name} live adapter is not configured yet; set the adapter back to "mock" or add credentials and the live implementation.`);
}

/** Pay Later is usable only with real Azania credentials, or with the mock in development / an explicit DEMO_MODE site. */
const advanceLive = !!(env.AZANIA_ADVANCE_BASE_URL && env.AZANIA_SP_ID && env.AZANIA_SP_PASSWORD);
export const advanceReady = advanceLive || env.NODE_ENV !== 'production' || env.DEMO_MODE === 'true';
const off = () => Promise.reject(new Error('Azania Pay Later is not configured (no credentials and not a demo site).'));
const DISABLED_ADVANCE: AzaniaAdvance = { name: 'disabled', live: false, checkUser: off, verifyOtp: off, requestLoan: off };

const g = globalThis as unknown as { __btIntegrations?: { bank: AzaniaBank; advance: AzaniaAdvance; sms: Sms; whatsapp: WhatsApp; email: Email; storage: Storage; ai: Ai } };

function build() {
  // Serverless hosts (Vercel) have a read-only filesystem: local storage falls back to the
  // temporary directory, which is NOT persistent. Production needs STORAGE_ADAPTER=s3.
  const storageDir = process.env.VERCEL
    ? join(tmpdir(), 'bt-storage')
    : resolve(process.cwd(), env.STORAGE_LOCAL_DIR.startsWith('/') ? env.STORAGE_LOCAL_DIR : `../../${env.STORAGE_LOCAL_DIR.replace(/^\.\//, '')}`);
  if (process.env.VERCEL && env.STORAGE_ADAPTER === 'local') console.warn('[storage] Using temporary storage on a serverless host: uploads will not persist. Set STORAGE_ADAPTER=supabase.');
  return {
    bank: env.AZANIA_ADAPTER === 'mock' ? new MockAzaniaBank(env.AZANIA_SSO_SECRET) : notConfigured('Azania Bank'),
    // Pay Later (Partner Advance API): live only with base URL + partner id + password.
    // Live with real credentials; the mock only in development or an explicit demo site (never a real shop);
    // otherwise not configured, and Pay Later stays hidden (see advanceReady / payLaterOn).
    advance: advanceReady ? azaniaAdvanceFromEnv({ AZANIA_ADVANCE_BASE_URL: env.AZANIA_ADVANCE_BASE_URL, AZANIA_SP_ID: env.AZANIA_SP_ID, AZANIA_SP_PASSWORD: env.AZANIA_SP_PASSWORD, NODE_ENV: env.NODE_ENV }) : DISABLED_ADVANCE,
    // Textify is a stub until their API details arrive: it fails every send with a clear error.
    sms: env.SMS_ADAPTER === 'mock' ? new MockSms() : new TextifySms({ url: env.SMS_API_URL, key: env.SMS_API_KEY, sender: env.SMS_SENDER_ID }),
    whatsapp: env.WHATSAPP_ADAPTER === 'mock' ? new MockWhatsApp() : notConfigured('WhatsApp'),
    email: env.EMAIL_ADAPTER === 'mock' ? new MockEmail() : notConfigured('Email'),
    storage:
      env.STORAGE_ADAPTER === 'supabase'
        ? new SupabaseStorage(env.SUPABASE_URL.replace(/\/$/, ''), env.SUPABASE_SECRET_KEY, env.STORAGE_BUCKET)
        : env.STORAGE_ADAPTER === 'local'
          ? new LocalStorage(storageDir)
          : new UnconfiguredS3Storage(),
    ai: env.AI_ADAPTER === 'anthropic' && env.ANTHROPIC_API_KEY ? new AnthropicAi(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL) : new MockAi(),
  };
}

export const integrations = (g.__btIntegrations ??= build());

/** True only when SMS really reach phones (no live adapter exists yet: mock and the Textify stub are not). */
export const smsDelivering = integrations.sms.live === true;

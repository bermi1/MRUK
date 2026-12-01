import 'server-only';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { azaniaAdvanceFromEnv, type AzaniaAdvance, AnthropicAi, LocalStorage, SupabaseStorage, MockAi, MockAzaniaBank, MockEmail, MockSms, MockWhatsApp, UnconfiguredS3Storage, type Ai, type AzaniaBank, type Email, type Sms, type Storage, type WhatsApp } from '@bt/integrations';
import { env } from './env';

/**
 * Adapter registry. Every external service is chosen by configuration only
 * (CLAUDE.md rule 5): mock adapters until real credentials are provided.
 */
function notConfigured(name: string): never {
  throw new Error(`${name} live adapter is not configured yet; set the adapter back to "mock" or add credentials and the live implementation.`);
}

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
    advance: azaniaAdvanceFromEnv({ AZANIA_ADVANCE_BASE_URL: env.AZANIA_ADVANCE_BASE_URL, AZANIA_SP_ID: env.AZANIA_SP_ID, AZANIA_SP_PASSWORD: env.AZANIA_SP_PASSWORD, NODE_ENV: env.NODE_ENV }),
    sms: env.SMS_ADAPTER === 'mock' ? new MockSms() : notConfigured('SMS'),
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

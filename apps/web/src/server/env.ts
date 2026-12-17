import 'server-only';
import { z } from 'zod';
import { mockGatewayAllowed } from '@bt/core';

// `next build` loads server modules to collect page data; real settings are only
// required when the site runs, so the build never depends on secrets being present.
const building = process.env.NEXT_PHASE === 'phase-production-build';
// With SUPABASE_URL + SUPABASE_DB_PASSWORD the database address is derived (see packages/db/src/supabase.ts).
const derivedDb = !!process.env.SUPABASE_DB_PASSWORD && !!process.env.SUPABASE_URL;

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: building || derivedDb ? z.string().default('') : z.string({ required_error: 'DATABASE_URL is not set (Vercel › Settings › Environment Variables, for this environment) — or set SUPABASE_URL and SUPABASE_DB_PASSWORD' }).min(1),
  SESSION_SECRET: z.string().default(''),
  APP_URL: z.string().url().default('http://localhost:3000'),
  AZANIA_ADAPTER: z.enum(['mock', 'live']).default('mock'),
  AZANIA_SSO_SECRET: z.string().default('dev-mini-app-sso-secret'),
  /** Partner Advance API (Pay Later). All three set = live adapter; otherwise the mock. Server-only. */
  AZANIA_ADVANCE_BASE_URL: z.string().default(''),
  AZANIA_SP_ID: z.string().default(''),
  AZANIA_SP_PASSWORD: z.string().default(''),
  /** mock | textify ("live" is an old alias of textify). */
  SMS_ADAPTER: z.enum(['mock', 'live', 'textify']).default('mock'),
  SMS_API_URL: z.string().default(''),
  SMS_API_KEY: z.string().default(''),
  /** Sender ID for this project's brand (Mr UK project: MRUK, Skywood project: Skywood). */
  SMS_SENDER_ID: z.string().default(''),
  /** Bulk SMS to uploaded lists: sending hours in EAT, e.g. "08-20" (default) or "off". */
  MARKETING_SEND_WINDOW: z.string().default('08-20'),
  WHATSAPP_ADAPTER: z.enum(['mock', 'live']).default('mock'),
  EMAIL_ADAPTER: z.enum(['mock', 'live']).default('mock'),
  /** Bearer secret for /api/cron/* (Vercel Cron sends it automatically when set). Empty = cron routes disabled. */
  CRON_SECRET: z.string().default(''),
  STORAGE_ADAPTER: z.enum(['local', 'supabase', 's3']).default('local'),
  STORAGE_BUCKET: z.string().default('bt-files'),
  SUPABASE_URL: z.string().default(''),
  SUPABASE_SECRET_KEY: z.string().default(''),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  AI_ADAPTER: z.enum(['mock', 'anthropic']).default('mock'),
  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),
  DEV_SHOW_OTP: z.string().default('false'),
  DEMO_MODE: z.string().default('false'),
});

const parsed = schema.parse(process.env);

if (parsed.NODE_ENV === 'production' && !building) {
  if (parsed.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET (32+ chars) is required in production');
  if (parsed.DEV_SHOW_OTP === 'true') throw new Error('DEV_SHOW_OTP must be false in production');
}

export const env = {
  ...parsed,
  SESSION_SECRET: parsed.SESSION_SECRET || 'dev-only-session-secret-change-me-0000000000',
  isProd: parsed.NODE_ENV === 'production',
  /** Show the one-time code on screen: in development, or on a demo site where SMS is mocked (no SMS is sent there). */
  showOtp: parsed.SMS_ADAPTER === 'mock' && ((parsed.DEV_SHOW_OTP === 'true' && parsed.NODE_ENV !== 'production') || parsed.DEMO_MODE === 'true'),
  /** UAT/staging with mock adapters: enables the mock-SSO demo sign-in. Never with live adapters. */
  demo: parsed.DEMO_MODE === 'true' && parsed.AZANIA_ADAPTER === 'mock',
  /** The mock card / bank gateways may take payments (development, or a DEMO_MODE UAT site); never on a real production store. */
  mockPayments: mockGatewayAllowed({ production: parsed.NODE_ENV === 'production', demo: parsed.DEMO_MODE === 'true' }),
};

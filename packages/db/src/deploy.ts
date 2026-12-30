/**
 * Build-time database setup for hosted environments (Vercel + Supabase).
 * Runs only when DB_SETUP_ON_BUILD=true:
 *   1. prisma db push  — create/update tables (refuses changes that would lose data)
 *   2. lock the Supabase Data API: enable Row Level Security on every table and
 *      revoke access for the public API roles (the app connects as the owner, which bypasses RLS)
 *   3. load the catalogue (and, on an empty database, the demo data, which the one-time production
 *      reset in seed.ts removes again on Vercel)
 */
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { applyBreakGlass } from './break-glass';
import { discoverPoolerHost, poolerUrls, supabaseRef } from './supabase';

// Accept true/True/"true"/1/yes. On Vercel, run automatically when the database settings
// are present, unless DB_SETUP_ON_BUILD is explicitly false.
const flag = (process.env.DB_SETUP_ON_BUILD ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();
const canConnect = !!process.env.DIRECT_URL || (!!process.env.SUPABASE_DB_PASSWORD && !!supabaseRef());
const on = ['true', '1', 'yes'].includes(flag) || (!!process.env.VERCEL && canConnect && !['false', '0', 'no'].includes(flag));
if (!on) {
  console.log('[db:deploy] Database setup skipped (DB_SETUP_ON_BUILD not true, or DIRECT_URL not set).');
  if (process.env.VERCEL) {
    const missing = ['ENCRYPTION_KEY', 'SESSION_SECRET', ...(canConnect ? [] : ['DIRECT_URL or SUPABASE_DB_PASSWORD'])].filter((k) => !process.env[k]);
    if (missing.length)
      console.warn(`[db:deploy] WARNING: ${missing.join(', ')} not set for this Vercel environment (${process.env.VERCEL_ENV}). The site will not work until they are added in Settings › Environment Variables with "${process.env.VERCEL_ENV}" ticked.`);
  }
  process.exit(0);
}
const here = dirname(fileURLToPath(import.meta.url));

async function resolveConnection() {
  if (process.env.DIRECT_URL) return;
  const ref = supabaseRef();
  const pw = process.env.SUPABASE_DB_PASSWORD;
  if (!ref || !pw) {
    console.error('[db:deploy] Set DIRECT_URL, or SUPABASE_URL + SUPABASE_DB_PASSWORD.');
    process.exit(1);
  }
  console.log('[db:deploy] Finding the Supabase pooler region…');
  const r = await discoverPoolerHost(ref, pw);
  if ('error' in r) {
    console.error(`[db:deploy] ${r.error}`);
    process.exit(1);
  }
  console.log(`[db:deploy] Supabase pooler: ${r.host}`);
  // Baked into the app bundle so the running site uses the same address.
  writeFileSync(resolve(here, 'pooler.generated.json'), JSON.stringify({ host: r.host }) + '\n');
  const urls = poolerUrls(r.host, ref, pw);
  process.env.DIRECT_URL = urls.direct;
  process.env.DATABASE_URL ??= urls.runtime;
}

let prisma: PrismaClient;

async function lockDataApi() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const roles = await prisma.$queryRaw<{ rolname: string }[]>`SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`;
  for (const { tablename } of tables) {
    const t = `"public"."${tablename.replace(/"/g, '""')}"`;
    await prisma.$executeRawUnsafe(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    for (const { rolname } of roles) await prisma.$executeRawUnsafe(`REVOKE ALL ON TABLE ${t} FROM "${rolname}"`);
  }
  console.log(`[db:deploy] Row Level Security on ${tables.length} tables; public API roles revoked: ${roles.map((r) => r.rolname).join(', ') || 'none'}.`);
}

/**
 * Break-glass 2FA reset: STAFF_2FA_RESET="a@x.co.tz,b@y.co.tz" in the hosting environment clears those
 * staff members' authenticator so their next sign-in shows a fresh QR code. Runs once per value
 * (remembered in Setting "ops.2faReset"), signs them out everywhere and writes an audit entry.
 */
async function resetStaff2fa() {
  const raw = (process.env.STAFF_2FA_RESET ?? '').trim().toLowerCase();
  if (!raw) return;
  const done = await prisma.setting.findUnique({ where: { key: 'ops.2faReset' } });
  if ((done?.value as { value?: string } | null)?.value === raw) {
    console.log('[db:deploy] STAFF_2FA_RESET already applied; remove it from the environment.');
    return;
  }
  const emails = raw.split(/[\s,]+/).filter((e) => /^[^@\s]+@[^@\s]+$/.test(e));
  const users = await prisma.staffUser.findMany({ where: { email: { in: emails } }, select: { id: true, email: true } });
  for (const u of users) {
    await prisma.staffUser.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecretEnc: null, failedLogins: 0, lockedUntil: null, active: true } });
    await prisma.session.deleteMany({ where: { staffId: u.id } });
    await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'staff.2fa.reset', entity: 'StaffUser', entityId: u.id } });
  }
  // Clear sign-in rate-limit windows too (keys are hashed, so all are cleared; they rebuild within minutes).
  await prisma.rateLimit.deleteMany({});
  await prisma.setting.upsert({ where: { key: 'ops.2faReset' }, create: { key: 'ops.2faReset', value: { value: raw, at: new Date().toISOString() } }, update: { value: { value: raw, at: new Date().toISOString() } } });
  console.log(`[db:deploy] Two-factor reset for ${users.length} staff account(s); they will see a new QR code at next sign-in.`);
}

/**
 * The Mr UK and Skywood builds start together and set up the same database, so one can lose a lock to the other.
 * Try a step up to 3 times. Only for steps that are safe to repeat.
 */
async function retry(step: string, run: () => unknown) {
  for (let n = 1; ; n++) {
    try {
      return await run();
    } catch (e) {
      if (n === 3) throw e;
      const wait = n * 8000 + Math.random() * 7000;
      console.warn(`[db:deploy] ${step} failed (try ${n} of 3), again in ${Math.round(wait / 1000)} s:`, e instanceof Error ? e.message : e);
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

async function main() {
  await resolveConnection();
  console.log('[db:deploy] Applying schema…');
  await retry('Schema', () => execSync('prisma db push --skip-generate', { stdio: 'inherit', env: process.env }));
  prisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });
  await retry('Row Level Security', lockDataApi);
  await resetStaff2fa();
  // Break-glass sign-in reset (STAFF_RESET_EMAIL + STAFF_RESET_PASSWORD, optional STAFF_RESET_ALL_2FA): docs/runbook.md.
  await applyBreakGlass(prisma);
  const brands = await prisma.brand.count();
  await prisma.$disconnect();
  if (brands === 0) {
    console.log('[db:deploy] Empty database — loading demo data…');
    execSync('tsx src/seed.ts', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: process.env.DIRECT_URL } });
    // On Vercel the one-time syncs (production reset of the demo orders, launch settings) apply straight away.
    if (process.env.VERCEL) execSync('tsx src/seed.ts --tokens', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: process.env.DIRECT_URL } });
  } else {
    console.log('[db:deploy] Data already present — not seeding.');
    // Design tokens live in the handoff file; keep the live brands in step with it.
    await retry('Live data sync', () => execSync('tsx src/seed.ts --tokens', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: process.env.DIRECT_URL } }));
  }
}

main().catch(async (e) => {
  console.error('[db:deploy] failed:', e instanceof Error ? e.message : e);
  await prisma?.$disconnect();
  process.exit(1);
});

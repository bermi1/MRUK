/**
 * Break-glass staff reset, run by deploy.ts on each hosted build (docs/runbook.md, "Locked out of the admin").
 *
 *   STAFF_RESET_EMAIL     one or more staff emails, comma-separated (case-insensitive)
 *   STAFF_RESET_PASSWORD  temporary password for all of them, at least 12 characters
 *   STAFF_RESET_ALL_2FA   true = switch the authenticator off for EVERY staff member (pre-launch only)
 *
 * For each named account: new temporary password (same scrypt hash as sign-in), authenticator removed,
 * must choose a new password at next sign-in, re-activated, lockout and sign-in rate limits cleared,
 * signed out everywhere, and an audit entry (never the password). The same values are applied once:
 * later builds with the variables still set do nothing, so a password the person has since chosen is
 * not overwritten. The password and full emails are never printed.
 */
import type { PrismaClient } from '@prisma/client';
import { hashPassword, sha256, verifyPassword } from './crypto';

export const BREAK_GLASS_ACTOR = 'system:break-glass';
export const BREAK_GLASS_ACTION = 'staff.break_glass_reset';
const MARK = 'ops.breakGlass';
const MIN_LENGTH = 12;

type Env = Record<string, string | undefined>;
type Log = { log: (m: string) => void; warn: (m: string) => void };

/** "bernard@bermitechs.com" -> "b*****d@bermitechs.com" */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  const u = user.length <= 2 ? `${user[0] ?? ''}*` : `${user[0]}${'*'.repeat(Math.min(5, user.length - 2))}${user[user.length - 1]}`;
  return `${u}@${domain}`;
}

const truthy = (v: string | undefined) => ['true', '1', 'yes'].includes((v ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase());

/** Sign-in rate-limit rows for one account (keys are stored hashed: see apps/web/src/server/ratelimit.ts). */
function loginLimitKeys(email: string, id: string): string[] {
  return [`staff-login:s:${email}`, `staff-totp:s:${id}`, `staff-password:s:${id}`].map((k) => sha256(k));
}

export interface BreakGlassResult {
  reset: string[];
  skipped?: 'not-set' | 'weak-password' | 'already-applied';
  all2faCleared: number;
}

export async function applyBreakGlass(prisma: PrismaClient, env: Env = process.env, out: Log = console): Promise<BreakGlassResult> {
  const result: BreakGlassResult = { reset: [], all2faCleared: 0 };

  // Optional, pre-launch only: no authenticator for anyone (applied on every build while set).
  if (truthy(env.STAFF_RESET_ALL_2FA)) {
    const users = await prisma.staffUser.findMany({ where: { OR: [{ totpEnabled: true }, { totpSecretEnc: { not: null } }] }, select: { id: true } });
    for (const u of users) {
      await prisma.staffUser.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecretEnc: null } });
      await prisma.auditLog.create({ data: { actor: BREAK_GLASS_ACTOR, action: BREAK_GLASS_ACTION, entity: 'StaffUser', entityId: u.id, diff: { totp: 'disabled', scope: 'all-staff' } } });
    }
    result.all2faCleared = users.length;
    out.warn(`[db:deploy] STAFF_RESET_ALL_2FA: authenticator switched off for ${users.length} staff account(s). Pre-launch only: remove STAFF_RESET_ALL_2FA and keep STAFF_2FA_REQUIRED=true before launch.`);
  }

  const rawEmails = (env.STAFF_RESET_EMAIL ?? '').trim();
  const password = env.STAFF_RESET_PASSWORD ?? '';
  if (!rawEmails || !password) {
    if (rawEmails || password) out.warn('[db:deploy] Break-glass reset skipped: set BOTH STAFF_RESET_EMAIL and STAFF_RESET_PASSWORD.');
    return { ...result, skipped: 'not-set' };
  }
  if (password.length < MIN_LENGTH) {
    out.warn(`[db:deploy] Break-glass reset skipped: STAFF_RESET_PASSWORD must be at least ${MIN_LENGTH} characters.`);
    return { ...result, skipped: 'weak-password' };
  }
  const emails = [...new Set(rawEmails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+$/.test(e)))].sort();

  // Same values already applied by an earlier build: do nothing (the stored hash never holds the password).
  const mark = await prisma.setting.findUnique({ where: { key: MARK } });
  const prev = mark?.value as { emails?: string; pw?: string } | null;
  if (prev?.emails === emails.join(',') && prev.pw && verifyPassword(password, prev.pw)) {
    out.warn('[db:deploy] Break-glass reset already applied with these values; nothing changed. REMOVE STAFF_RESET_EMAIL and STAFF_RESET_PASSWORD from Vercel now.');
    return { ...result, skipped: 'already-applied' };
  }

  const users = await prisma.staffUser.findMany({ where: { OR: emails.map((e) => ({ email: { equals: e, mode: 'insensitive' as const } })) }, select: { id: true, email: true } });
  for (const u of users) {
    await prisma.staffUser.update({
      where: { id: u.id },
      data: { passwordHash: hashPassword(password), totpEnabled: false, totpSecretEnc: null, mustChangePassword: true, passwordChangedAt: null, active: true, failedLogins: 0, lockedUntil: null },
    });
    await prisma.session.deleteMany({ where: { staffId: u.id } });
    await prisma.rateLimit.deleteMany({ where: { key: { in: loginLimitKeys(u.email.toLowerCase(), u.id) } } });
    await prisma.auditLog.create({ data: { actor: BREAK_GLASS_ACTOR, action: BREAK_GLASS_ACTION, entity: 'StaffUser', entityId: u.id, diff: { temporaryPassword: true, totp: 'disabled', mustChangePassword: true } } });
    result.reset.push(u.email);
  }
  const value = { emails: emails.join(','), pw: hashPassword(password), at: new Date().toISOString() };
  await prisma.setting.upsert({ where: { key: MARK }, create: { key: MARK, value }, update: { value } });

  const missing = emails.length - users.length;
  out.warn(
    `[db:deploy] Break-glass reset applied for ${users.length} account(s): ${users.map((u) => maskEmail(u.email)).join(', ') || 'none'}.${missing > 0 ? ` ${missing} email(s) not found.` : ''} REMOVE STAFF_RESET_EMAIL and STAFF_RESET_PASSWORD from Vercel now.`,
  );
  return result;
}

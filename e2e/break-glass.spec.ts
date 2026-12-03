import { applyBreakGlass, BREAK_GLASS_ACTION } from '../packages/db/src/break-glass';
import { hashPassword } from '../packages/db/src/crypto';
import { expect, test } from './fixtures';
import { db, staffSignIn } from './staff';

const TEMP = 'Temporary-Reset-2026';
const quiet = { log: () => undefined, warn: () => undefined };

test('break-glass reset: temporary password, authenticator removed, new password forced, audited without the password', async ({ page }) => {
  const c = db();
  const email = `bg-${Date.now().toString(36)}@mruk.co.tz`;
  const u = await c.staffUser.create({
    data: { name: 'Break Glass', email, roleId: 'support', brands: ['*'], passwordHash: hashPassword('Old-Password-2026!'), totpEnabled: true, totpSecretEnc: 'v1:x:y:z', active: false, passwordChangedAt: new Date(), failedLogins: 5, lockedUntil: new Date(Date.now() + 600_000) },
  });
  try {
    await c.setting.deleteMany({ where: { key: 'ops.breakGlass' } });
    // Password too short, or only one variable set: nothing happens.
    expect((await applyBreakGlass(c, { STAFF_RESET_EMAIL: email, STAFF_RESET_PASSWORD: 'short-pass' }, quiet)).skipped).toBe('weak-password');
    expect((await applyBreakGlass(c, { STAFF_RESET_EMAIL: email }, quiet)).skipped).toBe('not-set');
    expect((await c.staffUser.findUniqueOrThrow({ where: { id: u.id } })).totpEnabled).toBe(true);

    // Applied (case-insensitive, several emails, one unknown), and the log never shows the password.
    const lines: string[] = [];
    const sink = { log: (m: string) => lines.push(m), warn: (m: string) => lines.push(m) };
    const env = { STAFF_RESET_EMAIL: `${email.toUpperCase()}, nobody@example.com`, STAFF_RESET_PASSWORD: TEMP };
    const r = await applyBreakGlass(c, env, sink);
    expect(r.reset).toEqual([email]);
    expect(lines.join('\n')).toContain('Break-glass reset applied for 1 account(s)');
    expect(lines.join('\n')).not.toContain(TEMP);
    expect(lines.join('\n')).not.toContain(email);
    const after = await c.staffUser.findUniqueOrThrow({ where: { id: u.id } });
    expect(after).toMatchObject({ totpEnabled: false, totpSecretEnc: null, mustChangePassword: true, passwordChangedAt: null, active: true, failedLogins: 0, lockedUntil: null });
    const log = await c.auditLog.findFirst({ where: { action: BREAK_GLASS_ACTION, entityId: u.id } });
    expect(log?.actor).toBe('system:break-glass');
    expect(JSON.stringify(log)).not.toContain(TEMP);

    // A later build with the same values does nothing (does not overwrite a password chosen since).
    expect((await applyBreakGlass(c, env, quiet)).skipped).toBe('already-applied');

    // Sign in with the temporary password: (new QR code if 2FA is required, then) forced to choose a new password.
    await staffSignIn(page, email, { password: TEMP });
    await expect(page).toHaveURL(/\/admin\/account\?required=1/);
  } finally {
    await c.setting.deleteMany({ where: { key: 'ops.breakGlass' } });
    await c.auditLog.deleteMany({ where: { entityId: u.id } });
    await c.session.deleteMany({ where: { staffId: u.id } });
    await c.staffUser.delete({ where: { id: u.id } });
    await c.$disconnect();
  }
});

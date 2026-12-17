import 'server-only';
import { prisma, sha256 } from '@bt/db';

/** Staff invite links: /admin/join/<43-character token>. Only the hash is stored (StaffInvite.tokenHash). */
export const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const inviteHash = (token: string) => sha256(`invite:${token}`);

/** Any invite behind a join link (whatever its status). */
export async function findInvite(token: string) {
  if (!INVITE_TOKEN.test(token)) return null;
  return prisma.staffInvite.findUnique({ where: { tokenHash: inviteHash(token) } });
}

/** The invite behind a join link, if it can still be used (not used, revoked or expired). */
export async function findUsableInvite(token: string) {
  if (!INVITE_TOKEN.test(token)) return null;
  const inv = await prisma.staffInvite.findUnique({ where: { tokenHash: inviteHash(token) } });
  if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt <= new Date()) return null;
  return inv;
}

export type InviteStatus = 'pending' | 'used' | 'expired' | 'revoked';
export function inviteStatus(i: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): InviteStatus {
  return i.usedAt ? 'used' : i.revokedAt ? 'revoked' : i.expiresAt <= new Date() ? 'expired' : 'pending';
}

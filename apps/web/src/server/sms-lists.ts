import 'server-only';
import { prisma, type Prisma } from '@bt/db';
import { chunk, parseSendWindow, validSenderId, type ListResult } from '@bt/core';
import { env } from './env';

/**
 * Bulk SMS to uploaded lists (audience type "upload"): storage, opt-out filtering, sender ID,
 * sending window and retention. See docs/marketing.md › Upload numbers. Never log numbers.
 */
type Brand = 'mruk' | 'skywood';

const SENDER_DEFAULT: Record<Brand, string> = { mruk: 'MRUK', skywood: 'Skywood' };

/**
 * Sender ID per brand. Each brand is its own Vercel project (STORE_BRAND) with its own SMS_SENDER_ID.
 * Sending for the other brand, or without STORE_BRAND / a valid SMS_SENDER_ID, uses the brand
 * default (Mr UK = "MRUK", Skywood = "Skywood").
 */
export function smsSenderFor(brand: Brand): string {
  return process.env.STORE_BRAND === brand && validSenderId(env.SMS_SENDER_ID) ? env.SMS_SENDER_ID.trim() : SENDER_DEFAULT[brand];
}

/** DEFAULT 08:00–20:00 EAT (MARKETING_SEND_WINDOW, "off" to disable). Open question #9 in docs/marketing.md. */
export const sendWindow = parseSendWindow(env.MARKETING_SEND_WINDOW);

/** Numbers on the brand's opt-out list (unsubscribed by link, STOP or staff). */
export async function suppressedPhones(brand: Brand, phones: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const part of chunk(phones, 5_000)) {
    const rows = await prisma.subscriber.findMany({ where: { brandKey: brand, unsubscribedAt: { not: null }, phone: { in: part } }, select: { phone: true } });
    for (const r of rows) if (r.phone) out.add(r.phone);
  }
  return out;
}

/** Store a validated list (opt-outs already removed). Returns the list id. */
export async function createList(brand: Brand, input: { source: 'paste' | 'csv'; fileName: string; list: ListResult; optedOut: string[]; createdBy: string }): Promise<{ id: string; count: number }> {
  const blocked = new Set(input.optedOut);
  const keep = input.list.valid.filter((v) => !blocked.has(v.phone));
  const stats = { invalid: input.list.invalidCount, duplicates: input.list.duplicates, optedOut: blocked.size };
  const list = await prisma.recipientList.create({ data: { brandKey: brand, source: input.source, fileName: input.fileName, count: keep.length, stats: stats as Prisma.InputJsonValue, createdBy: input.createdBy } });
  for (const part of chunk(keep, 2_000)) await prisma.recipientListEntry.createMany({ data: part.map((v) => ({ listId: list.id, phone: v.phone, name: v.name })), skipDuplicates: true });
  return { id: list.id, count: keep.length };
}

/** Entries of a list still allowed to receive the brand's SMS (re-checks opt-outs at send time). */
export async function listRecipients(brand: Brand, listId: string): Promise<{ entries: { id: string; phone: string; name: string }[]; optedOut: number }> {
  const list = await prisma.recipientList.findUnique({ where: { id: listId }, select: { brandKey: true, purgedAt: true } });
  if (!list || list.brandKey !== brand || list.purgedAt) return { entries: [], optedOut: 0 };
  const entries = await prisma.recipientListEntry.findMany({ where: { listId }, select: { id: true, phone: true, name: true }, orderBy: { id: 'asc' } });
  const blocked = await suppressedPhones(brand, entries.map((e) => e.phone));
  return { entries: entries.filter((e) => !blocked.has(e.phone)), optedOut: blocked.size };
}

/** Retention: delete numbers of lists never attached after 1 day, and of sent/cancelled campaigns after 60 days. */
export async function purgeLists(now = new Date()): Promise<number> {
  const day = 86_400_000;
  const candidates = await prisma.recipientList.findMany({ where: { purgedAt: null, createdAt: { lt: new Date(now.getTime() - day) } }, select: { id: true, campaignId: true }, take: 500 });
  const campaignIds = candidates.map((l) => l.campaignId).filter((x): x is string => !!x);
  const done = new Set(
    (await prisma.campaign.findMany({ where: { id: { in: campaignIds }, status: { in: ['sent', 'cancelled'] }, updatedAt: { lt: new Date(now.getTime() - 60 * day) } }, select: { id: true } })).map((c) => c.id),
  );
  const ids = candidates.filter((l) => !l.campaignId || done.has(l.campaignId)).map((l) => l.id);
  if (!ids.length) return 0;
  await prisma.recipientListEntry.deleteMany({ where: { listId: { in: ids } } });
  await prisma.recipientList.updateMany({ where: { id: { in: ids } }, data: { purgedAt: now } });
  return ids.length;
}

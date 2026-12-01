import 'server-only';
import { prisma } from '@bt/db';
import { isoDayEAT, parseDayEAT, startOfDayEAT } from './admin/context';

/**
 * Pay Later loans dashboard (Admin › Pay Later loans). Read-only figures from the Azania Partner Advance
 * ledger: AdvanceLoan (one per order), LoanSettlement (kind LOAN: Azania owes us within 24 h) and the
 * cash-remainder Payments. Nothing here is estimated: every number is a count or sum of stored rows.
 * No PII: customer first name and the last four digits of the account only.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Loans the bank completed at some point (later reversals still count as booked, shown separately). */
export const BOOKED = ['COMPLETED', 'REVERSAL_DUE', 'REVERSED'] as const;
/** Orders that no longer owe cash (cancelled or rejected). */
const DEAD_ORDER = ['cancelled', 'rejected'];

export type RangeKey = 'today' | '7d' | '30d' | 'custom';
export type BrandPick = 'both' | 'mruk' | 'skywood';
export type SortKey = 'date' | 'number' | 'total' | 'loan' | 'cash' | 'tenor' | 'status' | 'due';

export interface LoanQuery {
  range: RangeKey;
  from: Date;
  /** Exclusive. */
  to: Date;
  brand: BrandPick;
  /** Brand keys after the staff member's scope is applied. */
  brands: string[];
  tenor: 1 | 2 | 3 | null;
  sort: SortKey;
  dir: 'asc' | 'desc';
  page: number;
}

/** Parse the page / export query string. `allowed` is the staff member's brand scope. */
export function parseLoanQuery(sp: Record<string, string | undefined>, allowed: string[], fallbackBrand: BrandPick = 'both'): LoanQuery {
  const today = startOfDayEAT();
  const tomorrow = new Date(today.getTime() + DAY);
  const range: RangeKey = sp.range === 'today' || sp.range === '7d' || sp.range === 'custom' ? sp.range : sp.range === '30d' ? '30d' : sp.from ? 'custom' : '30d';
  let from: Date;
  let to = tomorrow;
  if (range === 'today') from = today;
  else if (range === '7d') from = new Date(tomorrow.getTime() - 7 * DAY);
  else if (range === '30d') from = new Date(tomorrow.getTime() - 30 * DAY);
  else {
    from = parseDayEAT(sp.from) ?? new Date(tomorrow.getTime() - 30 * DAY);
    const toIncl = parseDayEAT(sp.to);
    to = toIncl ? new Date(toIncl.getTime() + DAY) : tomorrow;
    if (to <= from) to = new Date(from.getTime() + DAY);
    if (to.getTime() - from.getTime() > 400 * DAY) to = new Date(from.getTime() + 400 * DAY);
  }
  const b = sp.brand === 'mruk' || sp.brand === 'skywood' || sp.brand === 'both' ? sp.brand : fallbackBrand;
  const brands = b === 'both' ? allowed.filter((k) => k === 'mruk' || k === 'skywood') : allowed.includes(b) ? [b] : [];
  const t = Number(sp.tenor);
  const tenor = t === 1 || t === 2 || t === 3 ? t : null;
  const sorts: SortKey[] = ['date', 'number', 'total', 'loan', 'cash', 'tenor', 'status', 'due'];
  const sort = sorts.includes(sp.sort as SortKey) ? (sp.sort as SortKey) : 'date';
  const dir = sp.dir === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Math.min(10_000, Math.floor(Number(sp.page)) || 1));
  return { range, from, to, brand: b, brands, tenor, sort, dir, page };
}

/** Query string for links (keeps filters, overrides some). */
export function loanQs(q: LoanQuery, over: Record<string, string | number | null> = {}): string {
  const p: Record<string, string> = { range: q.range, brand: q.brand };
  if (q.range === 'custom') {
    p.from = isoDayEAT(q.from);
    p.to = isoDayEAT(new Date(q.to.getTime() - 1));
  }
  if (q.tenor) p.tenor = String(q.tenor);
  if (q.sort !== 'date') p.sort = q.sort;
  if (q.dir !== 'desc') p.dir = q.dir;
  if (q.page > 1) p.page = String(q.page);
  for (const [k, v] of Object.entries(over)) {
    if (v === null || v === '') delete p[k];
    else p[k] = String(v);
  }
  return new URLSearchParams(p).toString();
}

export interface LoanRow {
  id: string;
  orderNumber: string;
  date: Date;
  brand: string;
  firstName: string;
  account: string;
  products: string;
  orderTotal: number;
  orderStatus: string;
  loan: number;
  cash: number;
  cashCollected: number;
  tenor: number;
  status: string;
  loanId: string | null;
  cbsReference: string | null;
  failureReason: string;
  settlement: string | null;
  dueBy: Date | null;
}

export interface AttentionItem {
  kind: 'unknown' | 'overdue' | 'reversal';
  orderNumber: string;
  brand: string;
  amount: number;
  since: Date;
  detail: string;
}

export interface LoanDashboard {
  empty: boolean;
  attempts: number;
  booked: { count: number; value: number };
  cash: { due: number; collected: number; orders: number };
  settlement: { awaiting: { count: number; value: number }; overdue: { count: number; value: number }; settled: { count: number; value: number }; disputed: number };
  unknown: number;
  failed: number;
  pending: number;
  reversals: { due: number; done: number; dueValue: number };
  avgLoan: number;
  avgTenor: number;
  approvalRate: number | null;
  payLaterShare: number | null;
  allOrders: number;
  trend: { key: string; label: string; count: Record<string, number>; value: Record<string, number> }[];
  trendUnit: 'day' | 'week';
  aging: { label: string; count: number; value: number }[];
  byTenor: { tenor: number; count: number; value: number }[];
  byCategory: { name: string; value: number }[];
  topProducts: { name: string; brand: string; units: number; value: number }[];
  attention: AttentionItem[];
  rows: LoanRow[];
  total: number;
}

export const PER_PAGE = 25;

const firstName = (n: string) => (n.trim().split(/\s+/)[0] ?? '').slice(0, 30);
export const maskLast4 = (l4: string) => `****${(l4 || '').replace(/\D/g, '').slice(-4)}`;

/** The cash remainder once collected: Payment(method 'cash') moves pending → captured on delivery/pickup. */
function isCashPayment(p: { method: string; status: string }) {
  return p.status === 'captured' && p.method === 'cash';
}

async function loadRows(q: LoanQuery) {
  if (!q.brands.length) return [];
  return prisma.advanceLoan.findMany({
    where: { brandKey: { in: q.brands }, requestedAt: { gte: q.from, lt: q.to }, ...(q.tenor ? { tenorMonths: q.tenor } : {}) },
    orderBy: { requestedAt: 'desc' },
    take: 20_000,
    select: {
      id: true,
      brandKey: true,
      accountLast4: true,
      amount: true,
      cashAmount: true,
      tenorMonths: true,
      status: true,
      loanId: true,
      cbsReference: true,
      failureReason: true,
      requestedAt: true,
      completedAt: true,
      order: {
        select: {
          number: true,
          contactName: true,
          total: true,
          status: true,
          items: { select: { productId: true, name: true, qty: true, price: true, product: { select: { category: { select: { name: true } } } } } },
          payments: { select: { method: true, status: true, amount: true } },
        },
      },
      settlements: { where: { kind: 'LOAN' }, select: { status: true, dueBy: true, amount: true, settledAt: true } },
    },
  });
}

type Loaded = Awaited<ReturnType<typeof loadRows>>[number];

function toRow(l: Loaded): LoanRow {
  const s = l.settlements[0];
  return {
    id: l.id,
    orderNumber: l.order.number,
    date: l.requestedAt,
    brand: l.brandKey,
    firstName: firstName(l.order.contactName),
    account: maskLast4(l.accountLast4),
    products: l.order.items.map((i) => (i.qty > 1 ? `${i.name} ×${i.qty}` : i.name)).join(', '),
    orderTotal: l.order.total,
    orderStatus: l.order.status,
    loan: l.amount,
    cash: l.cashAmount,
    cashCollected: l.order.payments.filter(isCashPayment).reduce((a, p) => a + p.amount, 0),
    tenor: l.tenorMonths,
    status: l.status,
    loanId: l.loanId,
    cbsReference: l.cbsReference,
    failureReason: l.failureReason,
    settlement: s ? (s.status === 'AWAITING' && s.dueBy.getTime() < Date.now() ? 'OVERDUE' : s.status) : null,
    dueBy: s?.dueBy ?? null,
  };
}

const SORTERS: Record<SortKey, (a: LoanRow, b: LoanRow) => number> = {
  date: (a, b) => a.date.getTime() - b.date.getTime(),
  number: (a, b) => a.orderNumber.localeCompare(b.orderNumber),
  total: (a, b) => a.orderTotal - b.orderTotal,
  loan: (a, b) => a.loan - b.loan,
  cash: (a, b) => a.cash - b.cash,
  tenor: (a, b) => a.tenor - b.tenor,
  status: (a, b) => a.status.localeCompare(b.status),
  due: (a, b) => (a.dueBy?.getTime() ?? 0) - (b.dueBy?.getTime() ?? 0),
};

export function sortRows(rows: LoanRow[], sort: SortKey, dir: 'asc' | 'desc'): LoanRow[] {
  const f = SORTERS[sort];
  return [...rows].sort((a, b) => (dir === 'asc' ? f(a, b) : f(b, a)));
}

/** All loan rows for the filters, sorted (CSV export). */
export async function loanRowsForExport(q: LoanQuery): Promise<LoanRow[]> {
  return sortRows((await loadRows(q)).map(toRow), q.sort, q.dir);
}

/** Open items in the staff member's brands, whatever the date filter: a bank check or a late settlement must not hide. */
async function attention(brands: string[]): Promise<AttentionItem[]> {
  if (!brands.length) return [];
  const now = new Date();
  const [unknown, overdue, reversals] = await Promise.all([
    prisma.advanceLoan.findMany({ where: { brandKey: { in: brands }, status: 'UNKNOWN' }, orderBy: { requestedAt: 'asc' }, take: 100, select: { amount: true, requestedAt: true, brandKey: true, failureReason: true, order: { select: { number: true } } } }),
    prisma.loanSettlement.findMany({ where: { kind: 'LOAN', status: { in: ['AWAITING', 'OVERDUE'] }, dueBy: { lt: now }, loan: { brandKey: { in: brands } } }, orderBy: { dueBy: 'asc' }, take: 100, select: { amount: true, dueBy: true, loan: { select: { brandKey: true, order: { select: { number: true } } } } } }),
    prisma.advanceLoan.findMany({ where: { brandKey: { in: brands }, status: 'REVERSAL_DUE' }, orderBy: { reversalDueAt: 'asc' }, take: 100, select: { amount: true, reversalDueAt: true, updatedAt: true, brandKey: true, order: { select: { number: true } } } }),
  ]);
  return [
    ...unknown.map((l) => ({ kind: 'unknown' as const, orderNumber: l.order.number, brand: l.brandKey, amount: l.amount, since: l.requestedAt, detail: 'No clear answer from Azania Bank. Check the loan with the bank before releasing goods.' })),
    ...overdue.map((s) => ({ kind: 'overdue' as const, orderNumber: s.loan.order.number, brand: s.loan.brandKey, amount: s.amount, since: s.dueBy, detail: 'Settlement not received within 24 hours of the loan.' })),
    ...reversals.map((l) => ({ kind: 'reversal' as const, orderNumber: l.order.number, brand: l.brandKey, amount: l.amount, since: l.reversalDueAt ?? l.updatedAt, detail: 'Order cancelled or returned: the loan must be reversed to Azania Bank.' })),
  ];
}

export async function loanDashboard(q: LoanQuery): Promise<LoanDashboard> {
  const now = Date.now();
  const [loaded, allOrders, att] = await Promise.all([
    loadRows(q),
    q.brands.length ? prisma.order.count({ where: { brandKey: { in: q.brands }, createdAt: { gte: q.from, lt: q.to }, status: { notIn: DEAD_ORDER } } }) : 0,
    attention(q.brands),
  ]);
  const booked = loaded.filter((l) => (BOOKED as readonly string[]).includes(l.status));
  const bookedValue = booked.reduce((a, l) => a + l.amount, 0);

  // Cash remainder: owed on booked, unreversed loans whose order is still alive.
  const cashLoans = booked.filter((l) => l.status !== 'REVERSED' && l.cashAmount > 0 && !DEAD_ORDER.includes(l.order.status));
  const cashDue = cashLoans.reduce((a, l) => a + l.cashAmount, 0);
  const cashCollected = cashLoans.reduce((a, l) => a + Math.min(l.cashAmount, l.order.payments.filter(isCashPayment).reduce((s, p) => s + p.amount, 0)), 0);

  // Settlement position for loans in the period (kind LOAN rows).
  const settlement = { awaiting: { count: 0, value: 0 }, overdue: { count: 0, value: 0 }, settled: { count: 0, value: 0 }, disputed: 0 };
  const aging = [
    { label: '0–12 h', count: 0, value: 0 },
    { label: '12–24 h', count: 0, value: 0 },
    { label: 'Over 24 h', count: 0, value: 0 },
  ];
  for (const l of loaded) {
    const s = l.settlements[0];
    if (!s) continue;
    if (s.status === 'SETTLED') {
      settlement.settled.count++;
      settlement.settled.value += s.amount;
      continue;
    }
    if (s.status === 'DISPUTED') {
      settlement.disputed++;
      continue;
    }
    const late = s.dueBy.getTime() < now;
    const bucket = late ? settlement.overdue : settlement.awaiting;
    bucket.count++;
    bucket.value += s.amount;
    const ageH = (now - (s.dueBy.getTime() - 24 * HOUR)) / HOUR;
    const a = aging[ageH < 12 ? 0 : ageH < 24 ? 1 : 2]!;
    a.count++;
    a.value += s.amount;
  }

  // Trend: per day (≤ 45 days) or per week, split by brand; booked loans only.
  const span = q.to.getTime() - q.from.getTime();
  const unit: 'day' | 'week' = span > 45 * DAY ? 'week' : 'day';
  const step = unit === 'day' ? DAY : 7 * DAY;
  const nb = Math.max(1, Math.ceil(span / step));
  const trend = Array.from({ length: nb }, (_, i) => {
    const d = new Date(q.from.getTime() + i * step);
    const key = isoDayEAT(d);
    return { key, label: unit === 'day' ? String(Number(key.slice(8))) : `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`, count: { mruk: 0, skywood: 0 } as Record<string, number>, value: { mruk: 0, skywood: 0 } as Record<string, number> };
  });
  for (const l of booked) {
    const i = Math.floor((l.requestedAt.getTime() - q.from.getTime()) / step);
    const t = trend[i];
    if (!t) continue;
    t.count[l.brandKey] = (t.count[l.brandKey] ?? 0) + 1;
    t.value[l.brandKey] = (t.value[l.brandKey] ?? 0) + l.amount;
  }

  // Mix (booked loans).
  const tenors = new Map<number, { count: number; value: number }>();
  const cats = new Map<string, number>();
  const prods = new Map<string, { name: string; brand: string; units: number; value: number }>();
  for (const l of booked) {
    const t = tenors.get(l.tenorMonths) ?? { count: 0, value: 0 };
    t.count++;
    t.value += l.amount;
    tenors.set(l.tenorMonths, t);
    for (const it of l.order.items) {
      const v = it.price * it.qty;
      const c = it.product.category.name;
      cats.set(c, (cats.get(c) ?? 0) + v);
      const p = prods.get(it.productId) ?? { name: it.name, brand: l.brandKey, units: 0, value: 0 };
      p.units += it.qty;
      p.value += v;
      prods.set(it.productId, p);
    }
  }

  const rows = sortRows(loaded.map(toRow), q.sort, q.dir);
  const settled = loaded.filter((l) => l.status !== 'PENDING');
  return {
    empty: loaded.length === 0,
    attempts: loaded.length,
    booked: { count: booked.length, value: bookedValue },
    cash: { due: cashDue, collected: cashCollected, orders: cashLoans.length },
    settlement,
    unknown: loaded.filter((l) => l.status === 'UNKNOWN').length,
    failed: loaded.filter((l) => l.status === 'FAILED').length,
    pending: loaded.length - settled.length,
    reversals: { due: loaded.filter((l) => l.status === 'REVERSAL_DUE').length, done: loaded.filter((l) => l.status === 'REVERSED').length, dueValue: loaded.filter((l) => l.status === 'REVERSAL_DUE').reduce((a, l) => a + l.amount, 0) },
    avgLoan: booked.length ? Math.round(bookedValue / booked.length) : 0,
    avgTenor: booked.length ? booked.reduce((a, l) => a + l.tenorMonths, 0) / booked.length : 0,
    approvalRate: loaded.length ? Math.round((booked.length / loaded.length) * 100) : null,
    payLaterShare: allOrders ? Math.round((booked.filter((l) => !DEAD_ORDER.includes(l.order.status)).length / allOrders) * 100) : null,
    allOrders,
    trend,
    trendUnit: unit,
    aging,
    byTenor: [1, 2, 3].map((t) => ({ tenor: t, ...(tenors.get(t) ?? { count: 0, value: 0 }) })),
    byCategory: [...cats].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 8),
    topProducts: [...prods.values()].sort((a, b) => b.value - a.value).slice(0, 8),
    attention: att,
    rows: rows.slice((q.page - 1) * PER_PAGE, q.page * PER_PAGE),
    total: rows.length,
  };
}

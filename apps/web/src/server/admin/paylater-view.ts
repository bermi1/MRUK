import 'server-only';
import { cache } from 'react';
import { prisma } from '@bt/db';
import { getPayLaterStates } from '@/server/paylater';

/**
 * Pay Later (Azania Partner Advance) as staff see it. Everything Azania in the admin is shown only when
 * the switch is on for one of the staff member's brands, or when loans still need work there (a bank
 * check, a reversal, money Azania has not settled): switching Pay Later off never hides money owed.
 */
export const payLaterScope = cache(async (brands: string[]) => {
  const states = await getPayLaterStates();
  const on = brands.filter((b) => (b === 'mruk' || b === 'skywood') && states[b].enabled);
  const off = brands.filter((b) => !on.includes(b));
  const open = off.length
    ? await prisma.advanceLoan.groupBy({
        by: ['brandKey'],
        where: { brandKey: { in: off }, OR: [{ status: { in: ['PENDING', 'UNKNOWN', 'REVERSAL_DUE'] } }, { settlements: { some: { status: { not: 'SETTLED' } } } }] },
        _count: { _all: true },
      })
    : [];
  /** Brands where Azania appears in the admin. */
  const brandsShown = brands.filter((b) => on.includes(b) || open.some((o) => o.brandKey === b));
  return { on, brandsShown, show: brandsShown.length > 0 };
});

/** Finance work on Pay Later, counted the same way everywhere (nav badge, dashboards, order list). */
export const payLaterWork = cache(async (brands: string[]) => {
  const now = new Date();
  const lb = { brandKey: { in: brands } };
  const [unknown, overdue, awaiting, reversals, cash] = await Promise.all([
    prisma.advanceLoan.count({ where: { ...lb, OR: [{ status: 'UNKNOWN' }, { status: 'PENDING', requestedAt: { lt: new Date(now.getTime() - 2 * 60_000) } }] } }),
    prisma.loanSettlement.aggregate({ where: { kind: 'LOAN', status: { in: ['AWAITING', 'OVERDUE'] }, dueBy: { lt: now }, loan: lb }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.loanSettlement.aggregate({ where: { kind: 'LOAN', status: { in: ['AWAITING', 'OVERDUE'] }, dueBy: { gte: now }, loan: lb }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.loanSettlement.aggregate({ where: { kind: 'REVERSAL', status: { not: 'SETTLED' }, loan: lb }, _sum: { amount: true }, _count: { _all: true } }),
    // Cash parts still to collect on orders cleared for dispatch or on the road.
    prisma.payment.aggregate({ where: { method: 'cash', status: 'pending', order: { ...lb, paymentMethod: 'salary_advance', status: { in: ['approved', 'packed', 'out_for_delivery'] } } }, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  return {
    unknown,
    overdue: { n: overdue._count._all, amount: overdue._sum.amount ?? 0 },
    awaiting: { n: awaiting._count._all, amount: awaiting._sum.amount ?? 0 },
    reversals: { n: reversals._count._all, amount: -(reversals._sum.amount ?? 0) },
    cash: { n: cash._count._all, amount: cash._sum.amount ?? 0 },
    /** What Finance must act on now (sidebar badge). */
    action: unknown + overdue._count._all + reversals._count._all,
  };
});

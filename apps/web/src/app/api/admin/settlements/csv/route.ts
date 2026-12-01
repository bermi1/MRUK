import { prisma } from '@bt/db';
import { maskAccount } from '@bt/core';
import { staffForRoute } from '@/server/admin/context';
import { audit } from '@/server/audit';
import { brandScope } from '@/server/auth';

export const dynamic = 'force-dynamic';

function cell(v: string | number): string {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // CSV injection
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Azania settlement ledger for one batch day (or the last 60 days), for reconciliation with the bank statement. */
export async function GET(req: Request) {
  const ctx = await staffForRoute();
  if (!ctx) return new Response('Sign in required', { status: 401 });
  if (!ctx.can('advance')) return new Response('Forbidden', { status: 403 });
  const date = new URL(req.url).searchParams.get('date') ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const rows = await prisma.loanSettlement.findMany({
    where: { loan: { brandKey: { in: brandScope(ctx, null) } }, ...(day ? { batchDate: day } : { createdAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }) },
    include: { loan: { include: { order: { select: { number: true } } } } },
    orderBy: [{ batchDate: 'asc' }, { createdAt: 'asc' }],
  });
  const head = ['Batch day', 'Kind', 'Order', 'Brand', 'Account', 'Loan ID', 'CBS reference', 'Amount (TZS)', 'Tenor (months)', 'Completed', 'Due by', 'Status', 'Settled', 'Bank transfer ref'];
  const lines = [head.join(',')];
  for (const r of rows) {
    lines.push(
      [r.batchDate, r.kind, r.loan.order.number, r.loan.brandKey === 'mruk' ? 'Mr UK' : 'Skywood', maskAccount(r.loan.accountLast4), r.loan.loanId ?? '', r.loan.cbsReference ?? '', r.amount, r.loan.tenorMonths, r.loan.completedAt?.toISOString() ?? '', r.dueBy.toISOString(), r.status, r.settledAt?.toISOString() ?? '', r.bankTransferRef]
        .map(cell)
        .join(','),
    );
  }
  await audit(ctx.email, 'settlements.export', 'LoanSettlement', day ?? 'last-60-days', { rows: rows.length });
  return new Response(`﻿${lines.join('\r\n')}\r\n`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="azania-settlements-${day ?? 'last-60-days'}.csv"`, 'Cache-Control': 'no-store' },
  });
}

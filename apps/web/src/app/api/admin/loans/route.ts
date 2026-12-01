import { isoDayEAT, staffForRoute } from '@/server/admin/context';
import { audit } from '@/server/audit';
import { brandScope } from '@/server/auth';
import { loanRowsForExport, parseLoanQuery } from '@/server/loan-dashboard';

export const dynamic = 'force-dynamic';

function cell(v: string | number): string {
  const s = String(v);
  // Neutralise spreadsheet formulas (CSV injection) and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Excel-compatible CSV of Pay Later loan orders for the dashboard filters. First name and masked account only. */
export async function GET(req: Request) {
  const ctx = await staffForRoute();
  if (!ctx) return new Response('Sign in required', { status: 401 });
  if (!ctx.can('loans')) return new Response('Forbidden', { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams) as Record<string, string>;
  const q = parseLoanQuery(sp, brandScope(ctx, null));
  const rows = await loanRowsForExport(q);
  const head = ['Order', 'Date', 'Brand', 'Customer', 'Account', 'Products', 'Order total (TZS)', 'Loan (TZS)', 'Cash part (TZS)', 'Cash collected (TZS)', 'Months', 'Bank status', 'Loan ID', 'CBS reference', 'Settlement', 'Due by'];
  const lines = [head.join(',')];
  for (const r of rows) {
    lines.push(
      [r.orderNumber, r.date.toISOString(), r.brand === 'mruk' ? 'Mr UK' : 'Skywood', r.firstName, r.account, r.products, r.orderTotal, r.loan, r.cash, r.cashCollected, r.tenor, r.status, r.loanId ?? '', r.cbsReference ?? '', r.settlement ?? '', r.dueBy?.toISOString() ?? '']
        .map(cell)
        .join(','),
    );
  }
  const fromS = isoDayEAT(q.from);
  const toS = isoDayEAT(new Date(q.to.getTime() - 1));
  await audit(ctx.email, 'loans.export', 'AdvanceLoan', `${fromS}..${toS}`, { rows: rows.length, brands: q.brands, tenor: q.tenor });
  return new Response(`﻿${lines.join('\r\n')}\r\n`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="paylater-loans-${fromS}-to-${toS}.csv"`, 'Cache-Control': 'no-store' },
  });
}

import Link from 'next/link';
import { prisma, type Prisma } from '@bt/db';
import { ADVANCE_STATUS_LABEL, fmtDateTime, fmtTZS, formatTzPhone, isSettlementOverdue, LOAN_STATUS_LABEL, maskAccount, nextOrderStatuses, ORDER_STATUS_LABEL, paymentLabel, SETTLEMENT_STATUS_LABEL, staffConfirmed, transitionPermission, type AdvanceStatus, type LoanStatus, type OrderStatus, type PaymentMethod, type SettlementStatus } from '@bt/core';
import { editOrderItemsAction, receivePaymentAction, recordReturnAction, sendInvoiceAction, transitionOrderAction } from '@/app/actions/admin';
import { ResolveLoan } from '@/components/admin/ResolveLoan';
import { AForm } from '@/components/admin/AForm';
import { LISTABLE } from '@/server/listable';
import { ActBtn } from '@/components/admin/ActBtn';
import { BrandChip, Forbidden, OrderPill, Pill, Thumb } from '@/components/admin/ui';
import { adminFilters, orderWhere } from '@/server/admin/context';
import { requireStaff } from '@/server/auth';
import { releaseExpiredReservations } from '@/server/orders';

export const metadata = { title: 'Orders' };

const PHONE = ['pay_on_delivery', 'pay_before_delivery'];
const TABS: { key: string; label: string; statuses?: string[]; phone?: boolean }[] = [
  { key: 'all', label: 'All' },
  { key: 'placed', label: 'New', statuses: ['placed'], phone: true },
  { key: 'confirmed', label: 'Awaiting payment', statuses: ['confirmed'] },
  { key: 'bank_review', label: 'Needs bank check', statuses: ['bank_review'] },
  { key: 'approved', label: 'Cleared to dispatch', statuses: ['approved', 'packed'] },
  { key: 'out_for_delivery', label: 'Out for delivery', statuses: ['out_for_delivery'] },
  { key: 'delivered', label: 'Delivered', statuses: ['delivered'] },
  { key: 'unpaid', label: 'Online, not paid', statuses: ['placed'], phone: false },
  { key: 'closed', label: 'Cancelled / Rejected', statuses: ['cancelled', 'rejected'] },
];
const CHANNEL: Record<string, string> = { web: 'Web', app: 'App', azania: 'Azania app', shop: 'Shop (walk-in)' };
/** The forward path of an order; each step sends the customer an SMS. */
const STEPS: { status: OrderStatus; label: string }[] = [
  { status: 'confirmed', label: 'Confirmed' },
  { status: 'approved', label: 'Paid / cleared' },
  { status: 'out_for_delivery', label: 'Dispatched' },
  { status: 'delivered', label: 'Delivered' },
];
const PAGE = 50;
/** Tabs shown only when they hold orders (or are open): keeps the bar short. */
const OPTIONAL_TABS = ['bank_review', 'unpaid'];
const LOAN_PILL: Record<string, string> = { PENDING: 'pill-blue', COMPLETED: 'pill-green', FAILED: 'pill-grey', UNKNOWN: 'pill-amber', REVERSAL_DUE: 'pill-red', REVERSED: 'pill-violet' };
type ListLoan = { status: string; tenorMonths: number; cashAmount: number } | null;
/** "Pay Later · 2 mo + cash" in the order list; "Needs bank check" stands out. */
function payCell(method: string, loan: ListLoan) {
  if (method !== 'salary_advance' || !loan) return paymentLabel(method as PaymentMethod);
  return `Pay Later · ${loan.tenorMonths} mo${loan.cashAmount > 0 ? ' + cash' : ''}`;
}

function actionLabel(from: string, to: OrderStatus, method: string): string {
  if (to === 'confirmed') return 'Confirm order and create invoice';
  if (to === 'approved' && from === 'confirmed') return method === 'pay_on_delivery' ? 'Clear for dispatch (pay on delivery)' : 'Payment received';
  if (to === 'placed' && from === 'confirmed') return 'Not paid · back to the Order desk';
  if (to === 'approved') return from === 'placed' ? 'Confirm payment' : 'Approve';
  return { packed: 'Mark packed', out_for_delivery: 'Dispatch', delivered: 'Mark delivered', cancelled: 'Cancel order', rejected: 'Reject', bank_review: 'Send to bank review', placed: 'Reopen' }[to as string] ?? ORDER_STATUS_LABEL[to];
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff();
  if (!ctx.can('orders')) return <Forbidden what="orders" />;
  await releaseExpiredReservations();
  const sp = await searchParams;
  const f = await adminFilters(ctx);
  const ow = orderWhere(f);
  // Each team opens on its own queue: Order desk → New, Finance → Awaiting payment, Storekeeper → Cleared to dispatch.
  const home = ctx.can('*') ? 'all' : ctx.can('orders.confirm') ? 'placed' : ctx.can('payments.approve') ? 'confirmed' : ctx.can('orders.dispatch') ? 'approved' : 'all';
  // A search looks across every status unless a status tab was picked on purpose.
  const tab = TABS.find((t) => t.key === (sp.status ?? (sp.q ? 'all' : home))) ?? TABS[0]!;
  const page = Math.max(1, Math.min(200, Number(sp.page) || 1));
  const q = (sp.q ?? '').trim().slice(0, 60);
  // Phones are stored as +255…: accept 0754…, 255754… or +255 754… and match on the national digits.
  const digits = q.replace(/\D/g, '').replace(/^0/, '').replace(/^255/, '');
  const where: Prisma.OrderWhereInput = {
    ...ow,
    ...(tab.statuses ? { status: { in: tab.statuses } } : {}),
    ...(tab.phone === true ? { paymentMethod: { in: PHONE } } : tab.phone === false ? { paymentMethod: { notIn: PHONE } } : {}),
    ...(q ? { OR: [{ number: { contains: q.toUpperCase() } }, { contactName: { contains: q, mode: 'insensitive' } }, ...(digits.length >= 3 ? [{ contactPhone: { contains: digits } }] : [])] } : {}),
  };
  const [counts, phoneNew, total, orders] = await Promise.all([
    prisma.order.groupBy({ by: ['status'], where: ow, _count: { _all: true } }),
    prisma.order.count({ where: { ...ow, status: 'placed', paymentMethod: { in: PHONE } } }),
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE, take: PAGE, include: { advanceLoan: { select: { status: true, tenorMonths: true, cashAmount: true } } } }),
  ]);
  const countOf = (t: (typeof TABS)[number]) => {
    const n = counts.filter((c) => !t.statuses || t.statuses.includes(c.status)).reduce((a, c) => a + c._count._all, 0);
    return t.phone === true ? phoneNew : t.phone === false ? n - phoneNew : n;
  };
  // Typing a full order number opens it straight away.
  const exact = /^[A-Za-z]{2}-\d{3,8}$/.test(q) ? q.toUpperCase() : null;
  const selNo = sp.o && /^[A-Z]{2}-\d{3,8}$/.test(sp.o) ? sp.o : exact && orders.some((r) => r.number === exact) ? exact : orders[0]?.number;
  const o = selNo
    ? await prisma.order.findFirst({
        where: { number: selNo, brandKey: { in: f.allowed } },
        include: {
          items: { include: { product: { select: { images: true } } } },
          events: { orderBy: { at: 'asc' } },
          payments: { orderBy: { createdAt: 'desc' } },
          invoices: { orderBy: { issuedAt: 'desc' } },
          advance: { select: { status: true, termMonths: true, contract: { select: { number: true } } } },
          advanceLoan: { include: { settlements: { orderBy: { createdAt: 'asc' } } } },
        },
      })
    : null;
  const qs = (extra: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const all = { status: tab.key === 'all' ? undefined : tab.key, q: q || undefined, page: page > 1 ? page : undefined, o: selNo, ...extra };
    for (const [k, v] of Object.entries(all)) if (v !== undefined && v !== '') p.set(k, String(v));
    return `/admin/orders?${p}`;
  };
  const isAdvanceReview = o?.paymentMethod === 'salary_advance' && o.status === 'bank_review';
  const loan = o?.advanceLoan ?? null;
  // No usable answer from Azania (or none after 2 minutes): Finance confirms with the bank; cancelling waits.
  const bankCheck = !!loan && (loan.status === 'UNKNOWN' || (loan.status === 'PENDING' && Date.now() - loan.requestedAt.getTime() > 2 * 60_000));
  const loanRow = loan?.settlements.find((x) => x.kind === 'LOAN');
  const reversalRow = loan?.settlements.find((x) => x.kind === 'REVERSAL');
  const cashPay = o?.payments.find((p) => p.method === 'cash');
  const cashDue = !!loan && loan.status === 'COMPLETED' && cashPay?.status === 'pending' ? loan.cashAmount : 0;
  const byPhone = !!o && staffConfirmed(o.paymentMethod);
  const nexts = o
    ? nextOrderStatuses(o.status as OrderStatus)
        .filter((s) => !(isAdvanceReview && (s === 'approved' || s === 'rejected')) && !(s === 'bank_review' && o.paymentMethod !== 'salary_advance'))
        // New phone orders are confirmed by the Order desk, never approved straight away; online orders are never "confirmed".
        .filter((s) => !(o.status === 'placed' && byPhone && s === 'approved') && !(o.status === 'placed' && !byPhone && s === 'confirmed'))
        // Only the buttons of the steps this person's roles may take.
        .filter((s) => ctx.can(transitionPermission(o.status as OrderStatus, s)))
        // DEFAULT rule (server enforces it too): a paid order is cancelled only by Finance or management.
        .filter((s) => !(s === 'cancelled' && o.payments.some((p) => p.status === 'captured') && !ctx.can('payments.approve')))
        // Pay Later: cancel only once the bank outcome is known (draft policy).
        .filter((s) => !(s === 'cancelled' && (bankCheck || loan?.status === 'PENDING')))
    : [];
  const address = o?.addressLine.trim() ?? '';
  const editable = !!o && o.status === 'placed' && byPhone && ctx.can('orders.confirm');
  const addable = editable ? await prisma.product.findMany({ where: { brandKey: o!.brandKey, ...LISTABLE, price: { gt: 0 }, stock: { gt: 0 } }, orderBy: { name: 'asc' }, select: { id: true, model: true, name: true, price: true, stock: true } }) : [];

  // Storekeeper order: Pack → Dispatch → Delivered (Dispatch stays available to skip packing).
  const forward = o ? (nexts.includes('packed') ? 'packed' : nexts.includes('out_for_delivery') ? 'out_for_delivery' : nexts.find((s) => s !== 'cancelled' && s !== 'rejected' && s !== 'bank_review' && s !== 'placed')) : undefined;
  const others = nexts.filter((s) => s !== forward).sort((a, b) => Number(a === 'cancelled' || a === 'rejected') - Number(b === 'cancelled' || b === 'rejected'));
  const financePaid = !!o && forward === 'approved' && o.status === 'confirmed' && o.paymentMethod !== 'pay_on_delivery';
  const cashAtDoor = o ? (o.paymentMethod === 'pay_on_delivery' ? o.total : cashDue) : 0;
  const stepAt = o ? STEPS.findIndex((s) => s.status === (o.status === 'packed' ? 'approved' : o.status)) : -1;

  return (
    <div className="ad-stack">
    <div className={`ad-detail ${sp.o ? 'picked' : ''}`}>
      <section className="ad-card tight" id="order-list">
        <div className="ad-between">
          <nav className="ad-tabs" aria-label="Order status">
            {TABS.filter((t) => !OPTIONAL_TABS.includes(t.key) || t.key === tab.key || countOf(t) > 0).map((t) => (
              <Link key={t.key} data-testid={`queue-${t.key}`} href={`/admin/orders?${new URLSearchParams({ ...(t.key !== 'all' ? { status: t.key } : {}), ...(q ? { q } : {}) })}`} className="ad-tab" aria-current={t.key === tab.key ? 'true' : undefined}>
                {t.label} <span>{countOf(t)}</span>
              </Link>
            ))}
          </nav>
          <form action="/admin/orders" className="ad-row" role="search">
            {sp.status && tab.key !== 'all' && <input type="hidden" name="status" value={tab.key} />}
            <input className="ad-input" name="q" type="search" defaultValue={q} placeholder="Order no., name or phone" aria-label="Find order by number, name or phone" style={{ width: 'min(260px, 100%)' }} />
          </form>
        </div>
        <div className="ad-scroll">
          <table className="ad-table cards" style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th className="hide-sm">Region</th>
                <th className="hide-sm">Payment</th>
                <th>Status</th>
                <th className="r">Amount</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((r) => (
                <tr key={r.id} className={`link ${r.number === o?.number ? 'sel' : ''}`}>
                  <td className="ca">
                    <Link href={qs({ o: r.number })} className="num stretch" style={{ textDecoration: 'none' }} aria-label={`Open order ${r.number}`}>
                      {r.number}
                    </Link>
                    <div style={{ marginTop: 3 }}>
                      <BrandChip brand={r.brandKey} />
                    </div>
                  </td>
                  <td className="cc">
                    <div style={{ fontWeight: 500 }}>{r.contactName}</div>
                    <div style={{ fontSize: 11.5 }} className="ad-muted">
                      {CHANNEL[r.channel] ?? r.channel} · {fmtDateTime(r.createdAt)}
                    </div>
                  </td>
                  <td className="ad-muted2 hide-sm nw">{r.region}</td>
                  <td className="ad-muted2 hide-sm">{payCell(r.paymentMethod, r.advanceLoan)}</td>
                  <td className="cd">
                    {r.advanceLoan?.status === 'UNKNOWN' ? <Pill cls="pill-amber">Needs bank check</Pill> : <OrderPill status={r.status} />}
                  </td>
                  <td className="r cb" style={{ fontWeight: 500 }}>
                    {fmtTZS(r.total)}
                  </td>
                </tr>
              ))}
              {!orders.length && (
                <tr>
                  <td colSpan={6} className="ad-empty">
                    No orders match this view
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {total > PAGE && (
          <div className="ad-between" style={{ marginTop: 12, fontSize: 13 }}>
            <span className="ad-muted2">
              {(page - 1) * PAGE + 1}–{Math.min(total, page * PAGE)} of {total}
            </span>
            <span className="ad-row">
              {page > 1 && (
                <Link className="ad-btn line sm" href={qs({ page: page - 1, o: undefined })}>
                  Previous
                </Link>
              )}
              {page * PAGE < total && (
                <Link className="ad-btn line sm" href={qs({ page: page + 1, o: undefined })}>
                  Next
                </Link>
              )}
            </span>
          </div>
        )}
      </section>

      {o ? (
        <aside className="ad-card ad-stack s12" aria-label={`Order ${o.number}`} id="order-detail">
          {sp.o && (
            <a href="#order-list" className="ad-wlink ad-phone-only">
              ← Back to the order list
            </a>
          )}
          <div className="ad-between">
            <span className="ad-row" style={{ gap: 8 }}>
              <span className="mono" style={{ fontSize: 13, fontWeight: 600, color: '#12164A' }}>
                {o.number}
              </span>
              <BrandChip brand={o.brandKey} />
            </span>
            {bankCheck ? <Pill cls="pill-amber">Needs bank check</Pill> : <OrderPill status={o.status} />}
          </div>
          <div className="ad-box">
            <div style={{ fontSize: 14.5, fontWeight: 600 }}>{o.contactName}</div>
            <div className="ad-muted2" style={{ fontSize: 12.5, marginTop: 2 }}>
              {formatTzPhone(o.contactPhone)} · {o.region}
            </div>
            {address ? (
              <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="order-address">
                <span className="ad-muted2">Deliver to:</span> {address}, {o.region}
              </div>
            ) : (
              <div className="ad-err" role="note" style={{ marginTop: 4 }} data-testid="order-address-missing">
                No delivery address. Call the customer before dispatch.
              </div>
            )}
            <div className="ad-muted2" style={{ fontSize: 12.5 }}>
              Ordered via {CHANNEL[o.channel] ?? o.channel} · {fmtDateTime(o.createdAt)}
            </div>
          </div>
          {o.items.map((it) => (
            <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '52px 1fr auto', gap: 10, alignItems: 'center' }}>
              <Thumb src={it.product.images[0]} model={it.model} />
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{it.name}</div>
                <div className="ad-muted" style={{ fontSize: 12 }}>
                  Qty {it.qty} · {it.model}
                </div>
              </div>
              <span style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtTZS(it.price * it.qty)}</span>
            </div>
          ))}
          {editable && (
            <details className="ad-more" data-testid="edit-items">
              <summary>Change products (after calling the customer)</summary>
              <AForm action={editOrderItemsAction.bind(null, o.number)} submit="Save changes" className="ad-stack s8" label="Change products">
                {o.items.map((it) => (
                  <label key={it.id} className="ad-field">
                    {it.model} · {it.name} ({fmtTZS(it.price)} each)
                    <input name={`qty_${it.productId}`} type="number" min={0} max={20} defaultValue={it.qty} aria-label={`Quantity of ${it.model}`} />
                  </label>
                ))}
                <label className="ad-field">
                  Add a product (website price)
                  <select name="add_product" defaultValue="">
                    <option value="">None</option>
                    {addable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.model} · {p.name} · {fmtTZS(p.price)} · {p.stock} in stock
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ad-field">
                  Quantity to add
                  <input name="add_qty" type="number" min={1} max={20} defaultValue={1} />
                </label>
                <small className="ad-muted2" style={{ fontSize: 12 }}>Set a quantity to 0 to remove a product. Prices stay at the website price.</small>
              </AForm>
            </details>
          )}
          <div style={{ borderTop: '1px solid #ECEDF2', paddingTop: 10 }}>
            <div className="ad-kv">
              <span>Subtotal</span>
              <span>{fmtTZS(o.subtotal)}</span>
            </div>
            {o.discount > 0 && (
              <div className="ad-kv">
                <span>Discount {o.discountCode ? `(${o.discountCode})` : ''}</span>
                <span>−{fmtTZS(o.discount)}</span>
              </div>
            )}
            <div className="ad-kv">
              <span>Delivery</span>
              <span>{o.deliveryFee ? fmtTZS(o.deliveryFee) : 'Free'}</span>
            </div>
            <div className="ad-kv" style={{ fontWeight: 600 }}>
              <span>Total</span>
              <span>{fmtTZS(o.total)}</span>
            </div>
            {loan ? (
              <div className="ad-box" style={{ marginTop: 8 }} data-testid="order-paylater">
                <div className="ad-between" style={{ fontSize: 13.5, fontWeight: 600 }}>
                  <span>Pay Later by Azania Bank · {loan.tenorMonths} month{loan.tenorMonths > 1 ? 's' : ''}</span>
                  <Pill cls={LOAN_PILL[loan.status] ?? 'pill-grey'}>{LOAN_STATUS_LABEL[loan.status as LoanStatus] ?? loan.status}</Pill>
                </div>
                <div className="ad-kv">
                  <span>Azania loan · {maskAccount(loan.accountLast4)}</span>
                  <span>{fmtTZS(loan.amount)}</span>
                </div>
                <div className="ad-kv" data-testid="order-cash-part">
                  <span>Cash part</span>
                  <span>
                    {loan.cashAmount > 0
                      ? `${fmtTZS(loan.cashAmount)} · ${cashPay?.status === 'captured' ? 'collected' : cashPay?.status === 'pending' ? 'collect on delivery or pickup' : 'not collected'}`
                      : 'None'}
                  </span>
                </div>
                {loan.loanId && (
                  <div className="ad-kv">
                    <span>Loan ID · CBS ref</span>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {loan.loanId} · {loan.cbsReference}
                    </span>
                  </div>
                )}
                {loan.outstandingAmount !== null && (
                  <div className="ad-kv">
                    <span>Customer repays Azania</span>
                    <span>
                      {fmtTZS(loan.outstandingAmount)}
                      {loan.loanInterest !== null ? ` (interest ${fmtTZS(loan.loanInterest)})` : ''}
                    </span>
                  </div>
                )}
                {loanRow && (
                  <div className="ad-kv">
                    <span>Azania settlement</span>
                    <span>
                      {SETTLEMENT_STATUS_LABEL[(isSettlementOverdue(loanRow) ? 'OVERDUE' : loanRow.status) as SettlementStatus]}
                      {loanRow.status === 'SETTLED' ? (loanRow.bankTransferRef ? ` · ${loanRow.bankTransferRef}` : '') : ` · due ${fmtDateTime(loanRow.dueBy)}`}
                    </span>
                  </div>
                )}
                {loan.status === 'FAILED' && <div className="ad-muted2" style={{ fontSize: 12.5 }}>Azania Bank did not make the loan{loan.failureReason ? `: ${loan.failureReason}` : ''}. The customer was told to pay another way.</div>}
                {(loan.status === 'REVERSAL_DUE' || loan.status === 'REVERSED') && (
                  <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="order-cancel-outcome">
                    <b>{o.status === 'delivered' ? 'Returned after delivery' : 'Cancelled before dispatch'}:</b>{' '}
                    {loan.cashAmount > 0 ? (cashPay?.status === 'refunded' || o.status === 'delivered' ? 'cash part to refund to the customer; ' : 'cash part not collected; ') : ''}
                    {loan.status === 'REVERSED' ? `Azania loan reversed${reversalRow?.bankTransferRef ? ` (${reversalRow.bankTransferRef})` : ''}.` : 'Azania loan reversal due: Finance nets it from the next settlement or refunds Azania.'}
                  </div>
                )}
              </div>
            ) : (
              <div className="ad-kv">
                <span>Payment</span>
                <span>
                  {o.advance ? `Salary Advance (earlier flow) · ${o.advance.termMonths} months · ${ADVANCE_STATUS_LABEL[o.advance.status as AdvanceStatus] ?? o.advance.status}` : paymentLabel(o.paymentMethod as PaymentMethod)}
                </span>
              </div>
            )}
            {!loan && o.payments[0] && (
              <div className="ad-kv">
                <span>Reference</span>
                <span className="mono" style={{ fontSize: 12 }}>
                  {o.payments[0].reference || '—'} · {o.payments[0].receivedVia ? `${{ cash: 'cash', bank_transfer: 'bank transfer', other: 'other' }[o.payments[0].receivedVia] ?? o.payments[0].receivedVia} · ` : ''}{o.payments[0].status}
                </span>
              </div>
            )}
            {o.reservedUntil && (
              <div className="ad-kv">
                <span>Stock reserved until</span>
                <span>{fmtDateTime(o.reservedUntil)}</span>
              </div>
            )}
          </div>
          <h3 className="ad-h" style={{ fontSize: 13 }}>
            Timeline
          </h3>
          <div className="ad-tl">
            {o.events.map((e) => (
              <div key={e.id}>
                <span className="dot">
                  <i />
                  <s />
                </span>
                <div className="t">
                  <div style={{ fontWeight: 500 }}>{ORDER_STATUS_LABEL[e.status as OrderStatus] ?? e.status}</div>
                  <small>
                    {fmtDateTime(e.at)} · {e.note || e.actor}
                  </small>
                </div>
              </div>
            ))}
          </div>
          <div className="ad-btns">
            {ctx.can('invoices') && o.invoices[0] && (
              <a className="ad-btn ghost" href={`/api/admin/invoices/${o.invoices[0].number}`} target="_blank" rel="noopener">
                View invoice
              </a>
            )}
            {ctx.can('orders.confirm') && o.status === 'confirmed' && o.invoices[0] && o.invoices[0].status !== 'void' && (
              <>
                <ActBtn action={sendInvoiceAction.bind(null, o.invoices[0].number, 'whatsapp')} className="ad-btn line" showOk>
                  Send invoice by WhatsApp
                </ActBtn>
                <ActBtn action={sendInvoiceAction.bind(null, o.invoices[0].number, 'sms')} className="ad-btn line" showOk>
                  Send invoice by SMS
                </ActBtn>
              </>
            )}
            {ctx.can('advance') && o.advance?.contract && (
              <a className="ad-btn ghost" href={`/api/admin/contracts/${o.advance.contract.number}`} target="_blank" rel="noopener">
                Salary Advance contract
              </a>
            )}
          </div>
          {bankCheck && loan && (
            <div className="ad-alert warn" role="note" data-testid="order-bank-check">
              <b>Needs bank check.</b> No clear answer from Azania Bank, so we do not know if the loan exists. {ctx.can('advance.write') ? 'Confirm with Azania partner support, then record what the bank says.' : 'Finance is confirming with Azania Bank.'} Never ask the customer to try again; the order cannot be cancelled until this is resolved.
              {ctx.can('advance.write') && (
                <div style={{ marginTop: 8 }}>
                  <ResolveLoan id={loan.id} number={o.number} />
                </div>
              )}
            </div>
          )}
          {isAdvanceReview && !loan && o.advance?.status === 'submitted' && ctx.can('advance') && (
            <Link className="ad-btn line" href="/admin/advance">
              Waiting for Azania Bank (Salary Advance history)
            </Link>
          )}
          <ol className="ad-steps" aria-label="Order progress">
            {STEPS.map((s, i) => (
              <li key={s.status} className={stepAt >= i ? 'done' : ''} aria-current={stepAt === i ? 'step' : undefined}>
                {s.label}
              </li>
            ))}
          </ol>
          {forward && financePaid && (
            <div className="ad-stack s8">
              <AForm action={receivePaymentAction.bind(null, o.number)} submit="Payment received" submitClass="ad-btn block ok" className="ad-stack s8" label="Payment received">
                <div className="ad-pay">
                  <label className="ad-field">
                    Amount received (TZS)
                    <input name="amount" type="number" inputMode="numeric" min={1} step={1} required defaultValue={o.total} />
                  </label>
                  <label className="ad-field">
                    Method
                    <select name="via" defaultValue="bank_transfer" required>
                      <option value="bank_transfer">Bank transfer</option>
                      <option value="cash">Cash</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>
                <label className="ad-field">
                  Reference (required for bank transfer)
                  <input name="reference" maxLength={60} autoComplete="off" placeholder="Bank or receipt reference" />
                </label>
              </AForm>
              <small className="ad-muted2" style={{ fontSize: 12 }}>
                The amount must be the full order total, {fmtTZS(o.total)} (part payments are not recorded). Marks the invoice paid and sends the order to the Storekeeper.
              </small>
            </div>
          )}
          {forward && !financePaid && (
            <div className="ad-stack s8">
              <ActBtn
                action={transitionOrderAction.bind(null, o.number, forward)}
                className="ad-btn block ok"
                showOk
                ask={forward === 'delivered' ? { text: `Has the customer received order ${o.number}?${cashAtDoor ? ` Confirm the ${fmtTZS(cashAtDoor)} cash is collected.` : ''}`, yes: 'Yes, delivered' } : undefined}
              >
                {forward === 'delivered' && cashAtDoor ? `Mark delivered · cash ${fmtTZS(cashAtDoor)} collected` : actionLabel(o.status, forward, o.paymentMethod)}
              </ActBtn>
              <small className="ad-muted2" style={{ fontSize: 12 }}>
                {forward === 'confirmed'
                  ? 'Press after the call. Creates the invoice, texts the customer that the order is confirmed and sends it to Finance. Send the invoice itself with the WhatsApp or SMS button.'
                  : forward === 'approved' && o.status === 'confirmed' && o.paymentMethod === 'pay_on_delivery'
                    ? 'Cash is collected at the door: sends the order to the Storekeeper to dispatch.'
                  : forward === 'approved'
                  ? 'Records the payment, marks the invoice paid and sends the order to the Storekeeper.'
                  : forward === 'delivered' && cashAtDoor
                    ? 'Press when the driver hands over the cash: records the payment, marks the invoice paid and texts the customer. No cash, no handover: call the Order desk.'
                  : cashDue && (forward === 'packed' || forward === 'out_for_delivery')
                    ? `Azania loan completed. Collect ${fmtTZS(cashDue)} cash (the rest of the total) on delivery or at pickup. The customer gets an SMS.`
                    : 'The customer gets an SMS with the new status.'}
              </small>
            </div>
          )}
          {others.length > 0 && (
            <div className="ad-btns">
              {others.map((s) => (
                <ActBtn key={s} showOk action={transitionOrderAction.bind(null, o.number, s)} className={s === 'cancelled' || s === 'rejected' ? 'ad-btn danger' : 'ad-btn line'} confirm={s === 'cancelled' ? (loan?.status === 'COMPLETED' ? `Cancel order ${o.number}? Stock is returned, the cash part is not collected and the Azania loan becomes reversal due (Finance).` : `Cancel order ${o.number}? Stock is returned and payments refunded.`) : s === 'placed' ? `Send ${o.number} back to the Order desk as not paid?` : s === 'rejected' ? `Reject order ${o.number}? Stock is returned and payments refunded.` : undefined}>
                  {actionLabel(o.status, s, o.paymentMethod)}
                </ActBtn>
              ))}
            </div>
          )}
          {loan?.status === 'COMPLETED' && o.status === 'delivered' && ctx.can('advance.write') && (
            <details className="ad-more" data-testid="record-return">
              <summary>Item returned (standard returns)</summary>
              <AForm action={recordReturnAction.bind(null, loan.id)} submit="Record return" submitClass="ad-btn line" className="ad-stack s8" label={`Record return for ${o.number}`} confirm="Record this return? The Azania loan becomes reversal due.">
                <input className="ad-input" name="note" placeholder="Note (optional)" aria-label="Return note" maxLength={200} />
                <small className="ad-muted2" style={{ fontSize: 12 }}>Only once the item is back and checked. {loan.cashAmount > 0 ? `Refund the ${fmtTZS(loan.cashAmount)} cash part to the customer.` : ''}</small>
              </AForm>
            </details>
          )}
          <a className="ad-btn line" href={`/admin/orders/${o.number}/note`} target="_blank" rel="noopener">
            Print picking and delivery note
          </a>
        </aside>
      ) : (
        <aside className="ad-card ad-empty">Select an order to see details</aside>
      )}
    </div>
    </div>
  );
}

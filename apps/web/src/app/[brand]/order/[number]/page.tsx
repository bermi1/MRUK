import type { Metadata } from 'next';
import Link from 'next/link';
import { ADVANCE_STATUS_LABEL, ORDER_STATUS_LABEL, paymentLabel, type AdvanceStatus, type OrderStatus, type PaymentMethod } from '@bt/core';
import { CheckIcon } from '@/components/icons';
import { fmt, fmtDate, formatTzPhone } from '@/lib/format';
import { getT } from '@/server/locale';
import { confirmationToken } from '@/server/orders';
import { advanceSummary, orderForOwner } from '@/server/orderview';
import { verifySigned } from '@/server/session';

export const metadata: Metadata = { title: 'Your order', robots: { index: false } };

export default async function OrderPage({ params, searchParams }: { params: Promise<{ brand: string; number: string }>; searchParams: Promise<{ t?: string }> }) {
  const { brand, number } = await params;
  const linkToken = (await searchParams).t;
  const o = await orderForOwner(brand, number, linkToken);
  const tr = await getT();
  const t = confirmationToken(o.number);
  const status = o.status as OrderStatus;
  // Fresh from checkout (signed link): "received" until staff confirm. Opened later from the account: neutral heading.
  const fromCheckout = verifySigned(`order:${o.number}`, linkToken);
  const heading = !fromCheckout || status === 'cancelled' || status === 'rejected' ? tr('ordDetails') : status === 'placed' || status === 'bank_review' ? tr('ordReceived') : tr('ordConfirmed');
  const adv = advanceSummary(o);
  const method = o.paymentMethod as PaymentMethod;
  const byPhone = method === 'pay_on_delivery' || method === 'pay_before_delivery';
  const loan = o.advanceLoan;
  const loanDone = loan && ['COMPLETED', 'REVERSAL_DUE', 'REVERSED'].includes(loan.status);
  const steps = byPhone
    ? ['Our team calls you to confirm the order', method === 'pay_on_delivery' ? 'We send your invoice; pay cash when it arrives' : 'We send your invoice; pay by cash or bank transfer', 'Delivery team calls before arrival']
    : [
        method === 'salary_advance' ? (loan ? (loanDone ? 'Azania Bank approved your Pay Later loan' : loan.status === 'FAILED' ? 'Azania Bank did not complete the loan' : 'We confirm your Pay Later loan with Azania Bank') : 'Azania Bank reviews your Pay Later application') : 'Payment confirmed',
        'We pack your order at the warehouse',
        loan && loan.status === 'COMPLETED' && loan.cashAmount > 0 ? `Delivery team calls before arrival; pay the ${fmt(loan.cashAmount)} cash part then` : 'Delivery team calls before arrival',
      ];
  const advStatus = adv ? ADVANCE_STATUS_LABEL[adv.status as AdvanceStatus] : '';
  return (
    <div className="wrap confirm" style={{ maxWidth: 1100, paddingTop: 48 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ width: 72, height: 72, borderRadius: '50%', background: '#E6F4EE', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CheckIcon />
        </div>
        <h1 style={{ margin: '6px 0 0', fontSize: 'clamp(28px, 3.4vw, 42px)', fontWeight: 600, letterSpacing: '-.03em', lineHeight: 1.05 }} data-testid="order-heading">
          {heading}
        </h1>
        <div style={{ fontSize: 15.5, color: 'var(--muted2)', lineHeight: 1.6 }}>
          Order{' '}
          <span className="mono" style={{ color: 'var(--text)', fontWeight: 600 }} data-testid="order-number">
            {o.number}
          </span>{' '}
          is with our team ({ORDER_STATUS_LABEL[status].toLowerCase()}). We&apos;ve sent an SMS to {formatTzPhone(o.contactPhone)}.
        </div>
        <ol className="card" style={{ listStyle: 'none', margin: 0, padding: 18, display: 'flex', flexDirection: 'column', gap: 10, borderRadius: 20 }}>
          {steps.map((s, i) => (
            <li key={s} style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 14.5 }}>
              <span style={{ width: 26, height: 26, borderRadius: '50%', background: i === 0 ? 'var(--az)' : 'var(--surface)', color: i === 0 ? '#fff' : 'var(--muted2)', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link href={`/${brand}/track?o=${o.number}&t=${t}`} className="btn btn-primary">
            Track order
          </Link>
          <Link href={`/${brand}`} className="btn btn-outline">
            Keep shopping
          </Link>
          {adv?.contract && (
            <a href={`/api/orders/${o.number}/contract?t=${t}`} className="btn" style={{ background: '#EAF6FC', color: 'var(--monthly)' }} data-testid="download-contract">
              Download contract
            </a>
          )}
          {o.invoices[0] && (
            <a href={`/api/orders/${o.number}/invoice?t=${t}`} className="btn btn-outline" style={{ borderWidth: 1, borderColor: 'var(--line)' }}>
              Invoice {o.invoices[0].number}
            </a>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loan && (
          <div className="card" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="loan-card" data-status={loan.status}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img src="/brand/azania-mark.png" alt="Azania Bank" style={{ width: 40, height: 32, objectFit: 'contain' }} />
              <b style={{ fontSize: 15 }}>{tr('plxTitle')}</b>
            </div>
            {loanDone ? (
              <>
                <div style={{ fontSize: 14, lineHeight: 1.55 }} data-testid="loan-approved">
                  {tr('plxOrdApproved', { loan: fmt(loan.amount), months: loan.tenorMonths, total: loan.outstandingAmount ? fmt(loan.outstandingAmount) : '—', last4: loan.accountLast4 })}
                </div>
                <div className="row" style={{ fontSize: 14 }}>
                  <span style={{ color: 'var(--muted)' }}>{tr('plxLoanId')}</span>
                  <b className="mono" data-testid="loan-id">{loan.loanId}</b>
                </div>
                <div className="row" style={{ fontSize: 14 }}>
                  <span style={{ color: 'var(--muted)' }}>{tr('plxCbsRef')}</span>
                  <b className="mono" data-testid="loan-cbs">{loan.cbsReference}</b>
                </div>
                {loan.loanInterest !== null && (
                  <div className="row" style={{ fontSize: 14 }}>
                    <span style={{ color: 'var(--muted)' }}>{tr('plxInterest')}</span>
                    <b data-testid="loan-interest">{fmt(loan.loanInterest)}</b>
                  </div>
                )}
                {loan.outstandingAmount !== null && (
                  <div className="row" style={{ fontSize: 14 }}>
                    <span style={{ color: 'var(--muted)' }}>{tr('plxOutstanding')}</span>
                    <b className="monthly" data-testid="loan-outstanding">{fmt(loan.outstandingAmount)}</b>
                  </div>
                )}
                {loan.cashAmount > 0 && (
                  <div className="row" style={{ fontSize: 14, fontWeight: 600 }}>
                    <span>{tr('plxCashPart')}</span>
                    <span data-testid="loan-cash">{fmt(loan.cashAmount)}</span>
                  </div>
                )}
                {loan.cashAmount > 0 && <div style={{ fontSize: 13, color: 'var(--muted2)' }}>{tr('plxOrdCash', { cash: fmt(loan.cashAmount) })}</div>}
              </>
            ) : loan.status === 'FAILED' ? (
              <div style={{ fontSize: 14 }} data-testid="loan-failed">{tr('plxOrdFailed')}</div>
            ) : (
              <div style={{ fontSize: 14, lineHeight: 1.55 }} data-testid="loan-unknown">
                {tr('plxOrdUnknown', { order: o.number })}
              </div>
            )}
          </div>
        )}
        {adv && (
          <>
            <div className="sa-card">
              <div className="c1" />
              <div className="c2" />
              <div className="row-top" style={{ position: 'relative' }}>
                <img src="/brand/azania-bank.png" alt="Azania Bank" style={{ width: 62, height: 62, objectFit: 'contain', margin: '-8px 0 0 -8px' }} />
                <span className="badge" style={{ background: adv.status === 'rejected' ? 'var(--warn)' : 'var(--az)', color: '#fff', fontWeight: 600 }}>
                  {advStatus}
                </span>
              </div>
              <div className="mono" style={{ fontSize: 14, letterSpacing: '.14em', marginTop: 'auto', position: 'relative' }}>
                SALARY ADVANCE •••• {adv.accountLast4}
              </div>
              <div className="row" style={{ marginTop: 12, fontSize: 11, position: 'relative', color: 'var(--muted2)' }}>
                <div>
                  <div>HOLDER</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{o.contactName.toUpperCase()}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div>PLAN</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--monthly)' }}>{adv.months} months</div>
                </div>
              </div>
            </div>
            <div className="card" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 18, alignItems: 'center', borderRadius: 22, padding: 18 }}>
              <div style={{ width: 120, height: 120, borderRadius: '50%', background: `conic-gradient(#16825D 0deg, #16825D ${adv.percent * 3.6}deg, #E6E8EF ${adv.percent * 3.6}deg)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }} role="img" aria-label={`${adv.percent}% paid`}>
                <div style={{ width: 92, height: 92, borderRadius: '50%', background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 22, fontWeight: 700 }}>{adv.percent}%</span>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>paid</span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
                <div className="row">
                  <span style={{ color: 'var(--muted)' }}>Paid</span>
                  <b style={{ color: 'var(--ok)' }}>{fmt(adv.paid)}</b>
                </div>
                <div className="row">
                  <span style={{ color: 'var(--muted)' }}>Remaining</span>
                  <b>{fmt(adv.remaining)}</b>
                </div>
                <div className="row">
                  <span style={{ color: 'var(--muted)' }}>Monthly</span>
                  <b className="monthly">{fmt(adv.monthly)}</b>
                </div>
                <div className="row">
                  <span style={{ color: 'var(--muted)' }}>First deduction</span>
                  <b>{adv.firstDue ? fmtDate(adv.firstDue) : 'Next payday'}</b>
                </div>
              </div>
            </div>
          </>
        )}
        <div className="card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 18, borderRadius: 22 }}>
          {o.items.map((i) => (
            <div key={i.id} className="row" style={{ fontSize: 14 }}>
              <span className="amt-label">
                {i.name} × {i.qty}
              </span>
              <span className="amt">{fmt(i.price * i.qty)}</span>
            </div>
          ))}
          {o.discount > 0 && (
            <div className="row" style={{ fontSize: 14, color: 'var(--ok)' }}>
              <span className="amt-label">Savings</span>
              <span className="amt">−{fmt(o.discount)}</span>
            </div>
          )}
          <div className="row" style={{ fontSize: 14, color: 'var(--muted2)' }}>
            <span className="amt-label">Delivery · {o.region}</span>
            <span className="amt">{o.deliveryFee ? fmt(o.deliveryFee) : 'Free'}</span>
          </div>
          <div className="sumtotal" style={{ fontSize: 17, paddingTop: 10, gap: 12 }}>
            <span className="amt-label">Total · {paymentLabel(method)}</span>
            <span className="amt">{fmt(o.total)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

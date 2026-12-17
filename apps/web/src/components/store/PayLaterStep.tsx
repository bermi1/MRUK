'use client';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LOAN_TENORS, maxLoanAmount, MIN_LOAN_AMOUNT, normaliseAccount, OTP_MAX_ATTEMPTS, signatureMatches, splitPayment } from '@bt/core';
import { payLaterConfirmAction, payLaterStartAction, payLaterVerifyAction } from '@/app/actions/store';
import { fillVars } from '@/lib/fill';
import { fmt } from '@/lib/format';
import type { PAY_LATER_KEYS } from '@/lib/i18n';

export type PayLaterLabels = Record<(typeof PAY_LATER_KEYS)[number], string>;

interface Props {
  brand: { key: string; name: string };
  total: number;
  contact: { name: string; phone: string; email: string; address: string; consent: boolean };
  channel: 'web' | 'app' | 'azania';
  labels: PayLaterLabels;
  onBack: () => void;
}

type Phase = 'account' | 'otp' | 'plan';

function newKey(): string {
  const c = globalThis.crypto;
  return c && 'randomUUID' in c ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Pay Later through Azania Bank (Partner Advance API): account → SMS code → limit → loan amount and
 * term → summary with the loan / cash split → confirm. Only the masked account and the limit reach the
 * browser; the bank token stays on the server.
 */
export function PayLaterStep({ brand, total, contact, channel, labels: L, onBack }: Props) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('account');
  const [account, setAccount] = useState('');
  const [masked, setMasked] = useState('');
  const [otp, setOtp] = useState('');
  const [attempts, setAttempts] = useState(OTP_MAX_ATTEMPTS);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [limit, setLimit] = useState(0);
  const [loanInput, setLoanInput] = useState('');
  const [tenor, setTenor] = useState<number>(3);
  const [sig, setSig] = useState('');
  const [consents, setConsents] = useState<[boolean, boolean]>([false, false]);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const [booking, setBooking] = useState(false);
  // One key per confirm attempt: a repeated click or a retried request returns the same result.
  const idem = useRef(newKey());

  useEffect(() => {
    if (phase !== 'otp') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const maxLoan = maxLoanAmount(total, limit);
  const loan = loanInput === '' ? maxLoan : Number(loanInput.replace(/[,\s]/g, ''));
  const split = useMemo(() => splitPayment(total, limit, Number.isFinite(loan) ? Math.round(loan) : NaN), [total, limit, loan]);
  const errText = (code: string | undefined, fallback: string) => {
    const k = `plxErr_${code}` as keyof PayLaterLabels;
    return code && L[k] ? L[k] : fallback;
  };

  const sendCode = () =>
    start(async () => {
      setError('');
      if (!normaliseAccount(account)) return setError(L.plxErr_account);
      const r = await payLaterStartAction(brand.key, account);
      if (!r.ok) return setError(errText(r.code, r.error));
      setMasked(r.data!.account);
      setAttempts(r.data!.attemptsLeft);
      setResendAt(Date.now() + r.data!.resendIn * 1000);
      setNow(Date.now());
      setOtp('');
      setPhase('otp');
    });

  const verify = () =>
    start(async () => {
      setError('');
      if (!/^\d{6}$/.test(otp)) return setError(L.plxErr_otpFormat);
      const r = await payLaterVerifyAction(brand.key, otp);
      if (!r.ok) {
        if (typeof r.attemptsLeft === 'number') setAttempts(r.attemptsLeft);
        return setError(errText(r.code, r.error));
      }
      setLimit(r.data!.limit);
      setLoanInput('');
      idem.current = newKey();
      setPhase('plan');
    });

  const canSign = signatureMatches(sig, contact.name) && consents[0] && consents[1];
  const confirm = () => {
    if (!split.ok) return setError(split.error === 'limit_too_low' ? L.plxErr_limit : fillVars(L.plxErr_amount, { min: fmt(MIN_LOAN_AMOUNT), max: fmt(split.maxLoan) }));
    if (!canSign) return setError(L.plxErr_consents);
    setBooking(true);
    start(async () => {
      setError('');
      const r = await payLaterConfirmAction(brand.key, {
        name: contact.name,
        phone: contact.phone,
        email: contact.email,
        address: contact.address,
        consent: contact.consent,
        loanAmount: split.split.loan,
        tenorMonths: tenor,
        expectedTotal: total,
        signature: sig,
        consents,
        idempotencyKey: idem.current,
        channel,
      });
      if (!r.ok) {
        setBooking(false);
        setError(errText(r.code, r.error));
        // A declined or expired attempt needs a fresh confirm key (and, for an expired token, a new code).
        idem.current = newKey();
        if (r.code === 'session') setPhase('account');
        if (r.field === 'total') router.refresh();
        return;
      }
      router.push(r.data!.redirect);
    });
  };

  const months = (m: number) => (m === 1 ? L.plxMonth1 : fillVars(L.plxMonthsN, { n: m }));

  return (
    <section className="card" style={{ borderRadius: 26, padding: 26, display: 'flex', flexDirection: 'column', gap: 16 }} aria-labelledby="pl-h" data-testid="paylater-step">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <img src="/brand/azania-mark.png" alt="Azania Bank" style={{ width: 52, height: 40, objectFit: 'contain' }} />
        <div>
          <h1 id="pl-h" style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-.02em' }}>
            {L.plxTitle}
          </h1>
          <div style={{ fontSize: 13.5, color: 'var(--muted2)', lineHeight: 1.5 }}>{L.plxIntro}</div>
        </div>
      </div>

      {phase === 'account' && (
        <div className="form-grid">
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            {L.plxAccount}
            <input className="input" value={account} onChange={(e) => setAccount(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="0210 0000 00000" maxLength={24} name="plAccount" data-testid="pl-account" aria-invalid={!!error} />
          </label>
          <button type="button" className="btn btn-primary" onClick={sendCode} disabled={pending} data-testid="pl-send-code">
            {pending ? '…' : L.plxSendCode}
          </button>
        </div>
      )}

      {phase === 'otp' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 14, lineHeight: 1.5 }} data-testid="pl-code-sent">
            {fillVars(L.plxCodeSent, { account: masked })}
          </div>
          <label className="field">
            {L.plxCode}
            <input className="input mono" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} name="plOtp" data-testid="pl-otp" aria-invalid={!!error} style={{ letterSpacing: '.3em', fontSize: 20 }} />
          </label>
          <div className="row" style={{ fontSize: 13, color: 'var(--muted2)', flexWrap: 'wrap', gap: 8 }}>
            <span data-testid="pl-attempts">{fillVars(L.plxAttemptsLeft, { n: attempts })}</span>
            <span style={{ display: 'flex', gap: 14 }}>
              <button type="button" onClick={sendCode} disabled={pending || resendIn > 0} style={{ minHeight: 44, fontWeight: 600, color: resendIn > 0 ? 'var(--muted)' : 'var(--monthly)' }} data-testid="pl-resend">
                {resendIn > 0 ? fillVars(L.plxResendIn, { s: resendIn }) : L.plxResend}
              </button>
              <button type="button" onClick={() => (setPhase('account'), setError(''))} style={{ minHeight: 44, fontWeight: 600 }}>
                {L.plxChangeAccount}
              </button>
            </span>
          </div>
          <button type="button" className="btn btn-primary" onClick={verify} disabled={pending || attempts === 0} data-testid="pl-verify">
            {pending ? '…' : L.plxVerify}
          </button>
        </div>
      )}

      {phase === 'plan' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row" style={{ fontSize: 15 }}>
            <span>
              {L.plxLimit} · <span className="mono">{masked}</span>
            </span>
            <b data-testid="pl-limit">{fmt(limit)}</b>
          </div>
          {maxLoan >= MIN_LOAN_AMOUNT ? (
            <>
              <label className="field">
                {L.plxLoanAmount}
                <input type="range" min={MIN_LOAN_AMOUNT} max={maxLoan} step={1000} value={Number.isFinite(loan) ? Math.min(Math.max(loan, MIN_LOAN_AMOUNT), maxLoan) : maxLoan} onChange={(e) => setLoanInput(e.target.value)} aria-label={L.plxLoanAmount} style={{ minHeight: 44 }} />
                <input className="input" value={loanInput === '' ? String(maxLoan) : loanInput} onChange={(e) => setLoanInput(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" name="plLoan" data-testid="pl-loan" />
                <span style={{ fontSize: 12.5, color: 'var(--muted2)' }}>{fillVars(L.plxLoanRange, { min: fmt(MIN_LOAN_AMOUNT), max: fmt(maxLoan) })}</span>
              </label>
              <div>
                <div className="eyebrow-muted" style={{ marginBottom: 8 }}>
                  {L.plxTenor}
                </div>
                <div style={{ display: 'flex', gap: 8 }} role="radiogroup" aria-label={L.plxTenor}>
                  {LOAN_TENORS.map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={m === tenor} className={`chip chip-az ${m === tenor ? 'on' : ''}`} style={{ flex: 1, justifyContent: 'center', borderRadius: 14, padding: 12, fontWeight: 600, minHeight: 44 }} onClick={() => setTenor(m)} data-testid={`pl-tenor-${m}`}>
                      {months(m)}
                    </button>
                  ))}
                </div>
              </div>
              {split.ok && (
                <div className="card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="pl-split">
                  <div className="row" style={{ fontSize: 14 }}>
                    <span>
                      {L.plxLoanPart} · {months(tenor)}
                    </span>
                    <b className="monthly" data-testid="pl-loan-part">
                      {fmt(split.split.loan)}
                    </b>
                  </div>
                  <div className="row" style={{ fontSize: 14 }}>
                    <span>{L.plxCashPart}</span>
                    <b data-testid="pl-cash-part">{fmt(split.split.cash)}</b>
                  </div>
                  <div className="sumtotal" style={{ paddingTop: 8 }}>
                    <span>{L.plxTotal}</span>
                    <span>{fmt(total)}</span>
                  </div>
                  {split.split.cash > 0 && <div style={{ fontSize: 12.5, color: 'var(--muted2)', lineHeight: 1.5 }}>{fillVars(L.plxSplitNote, { limit: fmt(limit), loan: fmt(split.split.loan), cash: fmt(split.split.cash) })}</div>}
                  <div style={{ fontSize: 12.5, color: 'var(--muted2)', lineHeight: 1.5 }}>{L.plxInterestNote}</div>
                </div>
              )}
              <div style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--muted2)' }} data-testid="pl-policy">
                <b style={{ color: 'var(--text)' }}>{L.plxPolicyTitle}.</b> {L.plxPolicy}
              </div>
              <label className="field">
                {L.plxSign}
                <input className="input" value={sig} onChange={(e) => setSig(e.target.value)} placeholder={contact.name} name="signature" data-testid="pl-signature" />
              </label>
              <label className="check">
                <input type="checkbox" checked={consents[0]} onChange={(e) => setConsents([e.target.checked, consents[1]])} data-testid="pl-consent-0" />
                <span>{fillVars(L.plxConsentLoan, { loan: split.ok ? fmt(split.split.loan) : '—', months: tenor, store: brand.name })}</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={consents[1]} onChange={(e) => setConsents([consents[0], e.target.checked])} data-testid="pl-consent-1" />
                <span>{split.ok && split.split.cash > 0 ? fillVars(L.plxConsentCash, { cash: fmt(split.split.cash) }) : L.plxConsentPolicy}</span>
              </label>
            </>
          ) : (
            <div className="err">{L.plxErr_limit}</div>
          )}
        </div>
      )}

      <div className="err" role="alert" data-testid="pl-error">
        {error}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-outline" onClick={onBack} disabled={booking}>
          {L.plxBack}
        </button>
        {phase === 'plan' && maxLoan >= MIN_LOAN_AMOUNT && (
          <button type="button" className="btn btn-primary" style={{ flex: 1, background: canSign && split.ok ? undefined : '#B9BCC9' }} onClick={confirm} disabled={pending || booking} data-testid="pl-confirm">
            {booking ? L.plxWorking : L.plxConfirm}
          </button>
        )}
      </div>
    </section>
  );
}

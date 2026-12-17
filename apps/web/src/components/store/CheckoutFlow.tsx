'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isTzPhone, PAYMENT_METHOD_INFO, checkoutMethods, paymentAllowed, REGIONS, type PaymentMethod } from '@bt/core';
import { placeOrderAction, updateCartAction } from '@/app/actions/store';
import { fmt } from '@/lib/format';
import type { CartView } from '@/lib/types';
import { DiscountField } from './CartView';
import { PayLaterStep, type PayLaterLabels } from './PayLaterStep';

type Step = 'checkout' | 'paylater';

interface Props {
  brand: { key: string; name: string; legal: string; logo: string };
  cart: CartView;
  prefill: { name: string; phone: string; email: string };
  initialMethod: PaymentMethod;
  channel: 'web' | 'app' | 'azania';
  /** Admin switch: false leaves Pay Later (Azania) out entirely (the server rejects it too). */
  payLater: boolean;
  /** Pay Later step copy in the shopper's language (only sent while Pay Later is on). */
  plLabels: PayLaterLabels | null;
}

function Field({ label, error, children, wide }: { label: string; error?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className="field" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      {label}
      {children}
      {error && (
        <span className="err" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

export function CheckoutFlow({ brand, cart, prefill, initialMethod, channel, payLater, plLabels }: Props) {
  const METHODS = checkoutMethods(payLater);
  const router = useRouter();
  const [step, setStep] = useState<Step>('checkout');
  const [method, setMethod] = useState<PaymentMethod>(initialMethod);
  const [co, setCo] = useState({ name: prefill.name, phone: prefill.phone, email: prefill.email, address: '', consent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState('');
  const [pending, start] = useTransition();
  const b = `/${brand.key}`;

  const setRegion = (region: string) =>
    start(async () => {
      await updateCartAction(brand.key, { region });
      if (!paymentAllowed(method, region)) setMethod('card');
      router.refresh();
    });
  const validateContact = () => {
    const e: Record<string, string> = {};
    if (co.name.trim().length < 2) e.name = 'Enter your full name';
    if (!isTzPhone(co.phone)) e.phone = 'Enter a valid Tanzanian number, e.g. +255 754 000 214';
    // Every payment method delivers (no showroom pickup at checkout), so the address is required.
    if (co.address.trim().length < 5) e.address = 'Enter your delivery address or a nearby landmark';
    if (co.email && !/^\S+@\S+\.\S+$/.test(co.email)) e.email = 'Enter a valid email';
    if (!co.consent) e.consent = 'Please accept the privacy notice to continue';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const place = () => {
    setFormErr('');
    if (!validateContact()) return;
    if (method === 'salary_advance') {
      if (!payLater || !plLabels) return setFormErr('Pay Later is not available at the moment. You can still pay in full.');
      setStep('paylater');
      window.scrollTo({ top: 0 });
      return;
    }
    start(async () => {
      const r = await placeOrderAction(brand.key, { name: co.name, phone: co.phone, email: co.email, address: co.address, method, consent: co.consent, channel, expectedTotal: cart.total });
      if (!r.ok) {
        setFormErr(r.error);
        if (r.field) setErrors({ [r.field]: r.error });
        // The cart changed on the server (stock, code, price): show the current summary.
        if (r.field === 'total' || r.field === 'discount') router.refresh();
        return;
      }
      router.push(r.data!.redirect);
    });
  };

  const summary = (
    <div className="card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 17, fontWeight: 600 }}>Summary</div>
      {cart.lines.map((l) => (
        <div key={l.productId} className="row" style={{ fontSize: 14 }}>
          <span>
            {l.name} × {l.qty}
          </span>
          <span>{fmt(l.price * l.qty)}</span>
        </div>
      ))}
      {cart.discount > 0 && (
        <div className="row" style={{ fontSize: 14, color: 'var(--ok)' }}>
          <span>Savings</span>
          <span>−{fmt(cart.discount)}</span>
        </div>
      )}
      <DiscountField brand={brand.key} code={cart.discountCode} error={cart.discountError} saving={Math.max(0, cart.discount - cart.bundles.reduce((a, x) => a + x.saving, 0))} />
      <div className="row" style={{ fontSize: 14, color: 'var(--muted2)' }}>
        <span>Delivery · {cart.region}</span>
        <span>{cart.delivery ? fmt(cart.delivery) : 'Free'}</span>
      </div>
      <div className="sumtotal">
        <span>Total</span>
        <span data-testid="checkout-total">{fmt(cart.total)}</span>
      </div>
      {formErr && step === 'checkout' && (
        <div className="err" role="alert">
          {formErr}
        </div>
      )}
      <button type="button" className="btn btn-primary btn-block" onClick={place} disabled={pending || !cart.lines.length} data-testid="place-order">
        {pending ? 'Please wait…' : method === 'salary_advance' ? 'Continue to Pay Later' : `Place order · ${fmt(cart.total)}`}
      </button>
      <div className="note">Prices include VAT. You&apos;ll get an SMS with your order number.</div>
    </div>
  );

  if (!cart.lines.length && step === 'checkout')
    return (
      <div style={{ border: '1px dashed var(--line)', borderRadius: 20, padding: 40, textAlign: 'center', color: 'var(--muted2)', marginTop: 22 }}>
        Your cart is empty.{' '}
        <Link href={`${b}/shop`} style={{ fontWeight: 600, color: 'var(--monthly)' }}>
          Browse products
        </Link>
      </div>
    );

  if (step === 'checkout')
    return (
      <div className="two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card" aria-labelledby="del-h">
            <div id="del-h" style={{ fontSize: 17, fontWeight: 600 }}>
              Delivery
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }} role="radiogroup" aria-label="Delivery region">
              {REGIONS.map((r) => (
                <button key={r.name} type="button" role="radio" aria-checked={cart.region === r.name} className={`chip ${cart.region === r.name ? 'on' : ''}`} style={{ padding: '7px 13px', fontSize: 13 }} onClick={() => setRegion(r.name)} disabled={pending}>
                  {r.name}
                </button>
              ))}
            </div>
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Full name" error={errors.name}>
                <input className="input" value={co.name} onChange={(e) => setCo({ ...co, name: e.target.value })} autoComplete="name" aria-invalid={!!errors.name} name="name" />
              </Field>
              <Field label="Phone" error={errors.phone}>
                <input className="input" value={co.phone} onChange={(e) => setCo({ ...co, phone: e.target.value })} inputMode="tel" autoComplete="tel" placeholder="+255 7XX XXX XXX" aria-invalid={!!errors.phone} name="phone" />
              </Field>
              <Field label="Delivery address or landmark" error={errors.address} wide>
                <input className="input" value={co.address} onChange={(e) => setCo({ ...co, address: e.target.value })} autoComplete="street-address" placeholder="e.g. Mikocheni B, near the market" aria-invalid={!!errors.address} aria-required="true" name="address" />
              </Field>
              <Field label="Email (optional)" error={errors.email} wide>
                <input className="input" type="email" value={co.email} onChange={(e) => setCo({ ...co, email: e.target.value })} autoComplete="email" name="email" />
              </Field>
            </div>
          </section>
          <section className="card" aria-labelledby="pay-h">
            <div id="pay-h" style={{ fontSize: 17, fontWeight: 600 }}>
              Payment
            </div>
            <div className={`pay-grid ${METHODS.length % 2 ? 'odd' : ''}`} role="radiogroup" aria-label="Payment method">
              {METHODS.map((m) => {
                const info = PAYMENT_METHOD_INFO[m];
                const allowed = paymentAllowed(m, cart.region);
                return (
                  <button key={m} type="button" role="radio" aria-checked={method === m} disabled={!allowed} onClick={() => setMethod(m)} className="paym" style={{ border: method === m ? '2px solid var(--p)' : '1px solid var(--line)', opacity: allowed ? 1 : 0.5 }} data-testid={`pay-${m}`}>
                    {info.azania ? (
                      <span className="paym-az">
                        <img src="/brand/azania-mark.png" alt="Azania Bank" />
                      </span>
                    ) : (
                      <span className="paym-mono" style={{ background: info.tile }}>
                        {info.mono}
                      </span>
                    )}
                    <span style={{ textAlign: 'left' }}>
                      <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{m === 'salary_advance' ? 'Pay Later' : info.title}</span>
                      <span style={{ display: 'block', fontSize: 12, color: 'var(--muted2)' }}>{allowed ? info.sub : 'Only in Dar es Salaam'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <label className="check" style={{ marginTop: 16 }}>
              <input type="checkbox" checked={co.consent} onChange={(e) => setCo({ ...co, consent: e.target.checked })} aria-invalid={!!errors.consent} data-testid="consent" />
              <span>
                I agree that {brand.legal} processes my details to deliver this order, under the{' '}
                <Link href="/privacy" target="_blank" style={{ color: 'var(--monthly)', fontWeight: 600 }}>
                  Privacy Notice
                </Link>{' '}
                (Personal Data Protection Act, 2022).
              </span>
            </label>
            {errors.consent && <div className="err">{errors.consent}</div>}
          </section>
        </div>
        {summary}
      </div>
    );

  // Pay Later (Azania Bank Partner Advance): account → code → limit → loan amount and term → confirm.
  return (
    <div className="two-col" style={{ gridTemplateColumns: '1.5fr 1fr', marginTop: 18 }}>
      <PayLaterStep brand={{ key: brand.key, name: brand.name }} total={cart.total} contact={co} channel={channel} labels={plLabels!} onBack={() => setStep('checkout')} />
      <div className="card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignSelf: 'start' }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>Summary</div>
        {cart.lines.map((l) => (
          <div key={l.productId} className="row" style={{ fontSize: 14 }}>
            <span>
              {l.name} × {l.qty}
            </span>
            <span>{fmt(l.price * l.qty)}</span>
          </div>
        ))}
        <div className="row" style={{ fontSize: 14, color: 'var(--muted2)' }}>
          <span>Delivery · {cart.region}</span>
          <span>{cart.delivery ? fmt(cart.delivery) : 'Free'}</span>
        </div>
        <div className="sumtotal">
          <span>Total</span>
          <span data-testid="pl-order-total">{fmt(cart.total)}</span>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--muted2)', lineHeight: 1.5 }}>
          Deliver to {co.name}, {co.address}
        </div>
      </div>
    </div>
  );
}

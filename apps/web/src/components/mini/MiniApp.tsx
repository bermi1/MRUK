'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deliveryFee, fmtTZS, LOW_STOCK, monthlyInstalment, REGIONS, stockState, MAX_ADVANCE_TERM } from '@bt/core';
import { miniBuyAction } from '@/app/actions/mini';
import { CloseIcon } from '@/components/icons';
import { PImg } from '@/components/store/PImg';
import type { BrandKey } from '@/lib/types';

export interface MiniProduct {
  id: string;
  cat: string;
  sub: string;
  model: string;
  name: string;
  price: number;
  stock: number;
  img: string;
  features: string[];
}

export interface MiniBrand {
  key: BrandKey;
  name: string;
  legal: string;
  primary: string;
  dark: string;
  cats: { id: string; short: string }[];
  products: MiniProduct[];
}

export interface MiniCustomer {
  fullName: string;
}

type Step = 'shop' | 'detail';
const DEFAULT_REGION = 'Dar es Salaam';

function stockText(n: number) {
  const s = stockState(n);
  return s === 'out' ? 'Out of stock' : s === 'low' ? `Only ${n} left` : `${n} in stock`;
}

/** Ask the host Azania app to close the webview (bridge names are a placeholder until the bank's SDK is known). */
function closeMiniApp() {
  const w = window as unknown as { AzaniaBridge?: { close?: () => void }; ReactNativeWebView?: { postMessage: (m: string) => void } };
  if (w.AzaniaBridge?.close) return w.AzaniaBridge.close();
  if (w.ReactNativeWebView) return w.ReactNativeWebView.postMessage(JSON.stringify({ type: 'close' }));
  window.close();
  if (window.history.length > 1) window.history.back();
}

/** `brands` holds only the stores with Pay Later switched on (admin Settings); at least one. */
export function MiniApp({ brands }: { customer?: MiniCustomer; brands: Partial<Record<BrandKey, MiniBrand>> }) {
  const router = useRouter();
  const keys = (['mruk', 'skywood'] as const).filter((k) => brands[k]);
  const [step, setStep] = useState<Step>('shop');
  const [brandKey, setBrandKey] = useState<BrandKey>(keys[0] ?? 'mruk');
  const [cat, setCat] = useState('all');
  const [pid, setPid] = useState<string | null>(null);
  const [region, setRegion] = useState<string>(DEFAULT_REGION);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const shopScroll = useRef(0);
  const screenRef = useRef<HTMLDivElement>(null);

  const brand = (brands[brandKey] ?? brands[keys[0]!])!;
  const product = useMemo(() => brand.products.find((p) => p.id === pid) ?? null, [brand, pid]);

  // Scroll position: restore the shop list when coming back, start other steps at the top.
  useEffect(() => {
    const el = screenRef.current;
    if (!el) return;
    el.scrollTop = step === 'shop' ? shopScroll.current : 0;
    el.focus({ preventScroll: true });
  }, [step]);

  const go = (s: Step) => {
    if (step === 'shop' && screenRef.current) shopScroll.current = screenRef.current.scrollTop;
    setError('');
    setStep(s);
  };

  const grid = useMemo(() => brand.products.filter((p) => cat === 'all' || p.cat === cat), [brand, cat]);
  const fee = product ? deliveryFee(region, product.price) : 0;
  const total = product ? product.price + fee : 0;
  const themeStyle = { ['--p' as string]: brand.primary, ['--rs' as string]: '0px', ['--sel' as string]: brand.primary } as React.CSSProperties;

  // The purchase itself is the same Pay Later checkout as the website (account number, SMS code from Azania,
  // limit, 1/2/3 months, cash for anything above the limit). We only put the product in the cart and go there.
  const buy = () => {
    if (!product) return;
    setError('');
    startTransition(async () => {
      const r = await miniBuyAction({ brand: brandKey, productId: product.id, region });
      if (r.ok && r.data) return router.push(r.data.redirect);
      if (!r.ok) setError(r.error);
    });
  };


  // ---------------------------------------------------------------- 1 · Shop
  if (step === 'shop') {
    return (
      <div className="mn-screen" key={step} ref={screenRef} tabIndex={-1} style={themeStyle} aria-label="Shop">
        <header className="mn-top">
          <div className="mn-head">
            <button type="button" className="mn-iconbtn" aria-label="Close shop and return to Azania Bank" onClick={closeMiniApp}>
              <CloseIcon size={20} />
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mn-eyebrow">MINI APP IN AZANIA</div>
              <h1>{keys.length > 1 ? 'Mr UK and Skywood' : brand.name}</h1>
            </div>
            <img className="mn-azlogo" src="/brand/azania-mark.png" alt="Azania Bank" />
          </div>
          {keys.length > 1 && (
          <div className="mn-seg" role="group" aria-label="Store">
            {keys.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={brandKey === k}
                style={brandKey === k ? { background: brands[k]!.primary } : undefined}
                onClick={() => {
                  setBrandKey(k);
                  setCat('all');
                  shopScroll.current = 0;
                  if (screenRef.current) screenRef.current.scrollTop = 0;
                }}
              >
                {brands[k]!.name}
              </button>
            ))}
          </div>
          )}
          <div className="mn-limit">
            <div>
              <div className="l1">Pay Later by Azania Bank</div>
              <div className="l2">
                1, 2 or 3 months <small>your limit is shown after the SMS code</small>
              </div>
            </div>
          </div>
        </header>

        <nav className="mn-chips" aria-label="Categories">
          {[{ id: 'all', short: 'All' }, ...brand.cats].map((c) => (
            <button key={c.id} type="button" className="mn-chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.short}
            </button>
          ))}
        </nav>

        <div className="mn-grid">
          {grid.map((p) => {
            const disabled = p.stock <= 0;
            return (
              <button
                key={p.id}
                type="button"
                className="mn-card"
                aria-disabled={disabled}
                aria-label={`${p.name}, ${fmtTZS(monthlyInstalment(p.price, MAX_ADVANCE_TERM))} a month${p.stock <= 0 ? ', out of stock' : ''}`}
                onClick={() => {
                  if (disabled) return;
                  setPid(p.id);
                  go('detail');
                }}
              >
                <PImg src={p.img} alt="" model={p.model} sub={p.sub} cover size="md" />
                <span className="shade" />
                {disabled && (
                  <span className="over">
                    <span>Out of stock</span>
                  </span>
                )}
                <span className="meta">
                  <span className="nm" style={{ display: 'block' }}>
                    {p.name}
                  </span>
                  <span className="st" style={{ display: 'block', color: p.stock <= LOW_STOCK ? '#FFB199' : '#9FE0B5' }}>
                    {stockText(p.stock)}
                  </span>
                  <span className="mo" style={{ display: 'block' }}>
                    {fmtTZS(monthlyInstalment(p.price, MAX_ADVANCE_TERM))}/mo
                  </span>
                </span>
              </button>
            );
          })}
          {!grid.length && <div className="mn-empty">No products in this category yet.</div>}
          <p className="mn-note" style={{ gridColumn: '1 / -1', padding: '8px 0 0' }}>
            Monthly prices shown over 3 months, before Azania Bank interest. If a price is above your Azania limit, you pay the rest in cash on delivery.
          </p>
        </div>
      </div>
    );
  }
  // ---------------------------------------------------------------- 2 · Product and delivery, then Pay Later checkout
  if (step === 'detail' && product) {
    return (
      <div className="mn-screen white mn-col" key={step} ref={screenRef} tabIndex={-1} style={themeStyle} aria-label="Your order">
        <div className="mn-hero">
          <PImg src={product.img} alt={product.name} model={product.model} cover size="lg" />
          <button type="button" className="mn-iconbtn glass back" aria-label="Back to shop" onClick={() => go('shop')}>
            ‹
          </button>
          <span className="bpill">{brand.name}</span>
        </div>
        <div className="mn-sheet" style={{ flex: 1, paddingBottom: 96 }}>
          <div>
            <div className="mn-sub mn-mono">
              {product.model} · {stockText(product.stock)}
            </div>
            <h2>{product.name}</h2>
            <div className="mn-cash">Cash price {fmtTZS(product.price)}</div>
          </div>
          {product.features.length > 0 && (
            <ul className="mn-feats">
              {product.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}

          <div className="mn-label" id="mn-reg-l">
            Deliver to
          </div>
          <div className="mn-regions" role="group" aria-labelledby="mn-reg-l">
            {REGIONS.map((r) => {
              const f = deliveryFee(r.name, product.price);
              return (
                <button key={r.name} type="button" className="mn-region" aria-pressed={region === r.name} onClick={() => setRegion(r.name)}>
                  {r.name}
                  <small>{f === 0 ? 'Free' : fmtTZS(f)} · {r.eta}</small>
                </button>
              );
            })}
          </div>

          <div className="mn-box">
            <div className="mn-row">
              <span>Delivery</span>
              <span>
                {region} · {fee === 0 ? 'Free' : fmtTZS(fee)}
              </span>
            </div>
            <div className="mn-row">
              <span>Order total</span>
              <span>{fmtTZS(total)}</span>
            </div>
          </div>
          <div className="mn-fine">
            Next: enter your Azania Bank account number and the code Azania sends by SMS. You then see your limit and choose 1, 2 or 3 months. If the price is above your limit, the rest is paid in cash on delivery. Azania Bank confirms the interest and total repayment on approval.
          </div>
          {error && (
            <div className="mn-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="mn-foot">
          <button type="button" className="mn-cta" disabled={product.stock <= 0 || pending} onClick={buy}>
            {pending ? 'Please wait…' : `Continue with Pay Later · ${fmtTZS(total)}`}
          </button>
        </div>
      </div>
    );
  }

  // Fallback (e.g. product vanished): return to the shop.
  return (
    <div className="mn-screen" key={step} ref={screenRef}>
      <div className="mn-gate">
        <p>This product is no longer available.</p>
        <button type="button" className="mn-cta" onClick={() => go('shop')}>
          Back to Azania Shop
        </button>
      </div>
    </div>
  );
}

'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

/** Name of the first-party cookie that stores the visitor's choice (one year). */
export const CONSENT_COOKIE = 'bt_consent';
export type Consent = { v: 1; analytics: boolean; marketing: boolean; at: string };

/** Read the stored choice (null until the visitor decides). Optional scripts must check this before loading. */
export function readConsent(): Consent | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]*)`));
  if (!m) return null;
  try {
    const c = JSON.parse(decodeURIComponent(m[1]!)) as Consent;
    return c && c.v === 1 ? c : null;
  } catch {
    return null;
  }
}

function save(c: Omit<Consent, 'v' | 'at'>) {
  const value: Consent = { v: 1, ...c, at: new Date().toISOString() };
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(value))}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  window.dispatchEvent(new CustomEvent('bt:consent', { detail: value }));
}

export interface CookieLabels {
  title: string;
  body: string;
  /** Short version shown on phones. */
  short: string;
  policy: string;
  accept: string;
  essential: string;
  settings: string;
  save: string;
  necessary: string;
  necessaryNote: string;
  analytics: string;
  analyticsNote: string;
  marketing: string;
  marketingNote: string;
  always: string;
}

/**
 * Cookie notice (Tanzania PDPA 2022 / GDPR style): essential cookies only until the visitor chooses.
 * Accept all, Essential only, or choose per category in Settings. The choice is kept for a year.
 */
export function CookieConsent({ labels, policyHref }: { labels: CookieLabels; policyHref: string }) {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  useEffect(() => {
    if (navigator.webdriver) return;
    if (!readConsent()) setOpen(true);
    const reopen = () => {
      const c = readConsent();
      setAnalytics(!!c?.analytics);
      setMarketing(!!c?.marketing);
      setMore(true);
      setOpen(true);
    };
    window.addEventListener('bt:cookie-settings', reopen);
    return () => window.removeEventListener('bt:cookie-settings', reopen);
  }, []);

  if (!open) return null;
  const done = (c: { analytics: boolean; marketing: boolean }) => {
    save(c);
    setOpen(false);
    setMore(false);
  };

  return (
    <div className="ck" role="dialog" aria-modal="false" aria-labelledby="ck-t" aria-describedby="ck-b" data-testid="cookie-consent">
      <div className="ck-in">
        <div className="ck-copy">
          <p id="ck-t" className="ck-t">{labels.title}</p>
          <p id="ck-b" className="ck-b">
            <span className="ck-long">{labels.body}</span>
            <span className="ck-short">{labels.short}</span>{' '}
            <Link href={policyHref} className="ck-link">
              {labels.policy}
            </Link>
          </p>
          {more && (
            <ul className="ck-opts">
              <li>
                <span className="ck-opt-t">
                  <b>{labels.necessary}</b>
                  <small>{labels.necessaryNote}</small>
                </span>
                <span className="ck-always">{labels.always}</span>
              </li>
              <li>
                <label className="ck-opt-t" htmlFor="ck-an">
                  <b>{labels.analytics}</b>
                  <small>{labels.analyticsNote}</small>
                </label>
                <input id="ck-an" type="checkbox" role="switch" className="ck-sw" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} />
              </li>
              <li>
                <label className="ck-opt-t" htmlFor="ck-mk">
                  <b>{labels.marketing}</b>
                  <small>{labels.marketingNote}</small>
                </label>
                <input id="ck-mk" type="checkbox" role="switch" className="ck-sw" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
              </li>
            </ul>
          )}
        </div>
        <div className="ck-btns">
          {more ? (
            <button type="button" className="ck-btn ck-primary" onClick={() => done({ analytics, marketing })}>
              {labels.save}
            </button>
          ) : (
            <button type="button" className="ck-btn ck-ghost" onClick={() => setMore(true)}>
              {labels.settings}
            </button>
          )}
          <button type="button" className="ck-btn ck-ghost" onClick={() => done({ analytics: false, marketing: false })}>
            {labels.essential}
          </button>
          <button type="button" className={`ck-btn ${more ? 'ck-ghost' : 'ck-primary'}`} onClick={() => done({ analytics: true, marketing: true })}>
            {labels.accept}
          </button>
        </div>
      </div>
    </div>
  );
}

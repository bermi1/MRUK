import { ADVANCE_TERMS } from '@bt/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmt } from '@/lib/format';
import type { BrandKey } from '@/lib/types';
import { getBrand, getCms, getProducts } from '@/server/catalog';
import { JsonLd } from '@/components/seo/JsonLd';
import { brandImage, brandTitle, breadcrumbLd, faqLd, graph, pageMeta } from '@/server/seo';
import { getT } from '@/server/locale';
import { payLaterOn } from '@/server/paylater';
import { ArrowRightIcon } from '@/components/icons';

// Switched off in admin (Settings › Pay Later): the page is a 404 (so it drops out of the index and the sitemap).
export async function generateMetadata({ params }: { params: Promise<{ brand: string }> }): Promise<Metadata> {
  const { brand: key } = (await params) as { brand: BrandKey };
  if (!(await payLaterOn(key))) notFound();
  const [brand, cms, t] = await Promise.all([getBrand(key), getCms(key), getT()]);
  return pageMeta({ brand, path: '/pay-later', title: brandTitle(`${t('payLaterHow')}: pay monthly`, brand.name), description: t('payLaterIntro'), images: [{ url: brandImage(brand, cms), alt: t('salaryAdvance') }] });
}

const STEPS = [
  ['plStep1', 'plStep1Sub'],
  ['plStep2', 'plStep2Sub'],
  ['plStep3', 'plStep3Sub'],
  ['plStep4', 'plStep4Sub'],
  ['plStep5', 'plStep5Sub'],
] as const;
const ELIG = ['plElig1', 'plElig2', 'plElig3', 'plElig4'] as const;
const FAQ = [
  ['plQ1', 'plA1'],
  ['plQ2', 'plA2'],
  ['plQ3', 'plA3'],
  ['plQ4', 'plA4'],
  ['plQ5', 'plA5'],
] as const;

/** "How Pay Later works": steps, eligibility and FAQ (same content, each brand's own look). */
export default async function PayLaterPage({ params }: { params: Promise<{ brand: string }> }) {
  const { brand: key } = (await params) as { brand: BrandKey };
  // Switched off in admin (Settings › Pay Later): the page does not exist for this brand.
  if (!(await payLaterOn(key))) notFound();
  const [brand, cms, products, t] = await Promise.all([getBrand(key), getCms(key), getProducts(key), getT()]);
  const example = products.find((p) => p.id === cms.hero[0]?.pid) ?? products.find((p) => p.img) ?? products[0];
  const b = `/${key}`;
  return (
    <div className="pl">
      <JsonLd data={graph(faqLd(FAQ.map(([q, a]) => ({ q: t(q), a: t(a) }))), breadcrumbLd(brand, [{ name: t('payLaterHow'), path: '/pay-later' }]))} />
      <section className="pl-hero">
        <div className="wrap pl-hero-in">
          <div>
            <p className="pl-kicker">{t('salaryAdvance')}</p>
            <h1>{t('payLaterTitle')}</h1>
            <p className="pl-intro">{t('payLaterIntro')}</p>
            <div className="pl-cta">
              <Link href={`${b}/shop`} className="pl-btn">
                {t('plShop')} <ArrowRightIcon size={16} className="i-arrow" />
              </Link>
              <a href="#how" className="pl-link">
                {t('payLaterHow')}
              </a>
            </div>
          </div>
          {example && (
            <div className="pl-calc" aria-label={t('plExample', { name: example.name })}>
              <p className="pl-calc-t">{t('plExample', { name: example.name })}</p>
              <p className="pl-calc-p">{fmt(example.price)}</p>
              <ul>
                {ADVANCE_TERMS.map((m) => (
                  <li key={m}>
                    <span>{m === 1 ? t('plxMonth1') : t('months', { n: m })}</span>
                    <b>{t('perMonthShort', { amount: fmt(example.price / m) })}</b>
                  </li>
                ))}
              </ul>
              <img src="/brand/azania-bank.png" alt="Azania Bank" width={41} height={32} loading="lazy" />
            </div>
          )}
        </div>
      </section>

      <section id="how" className="wrap pl-sec" aria-labelledby="pl-how">
        <h2 id="pl-how">{t('payLaterHow')}</h2>
        <ol className="pl-steps">
          {STEPS.map(([a, s], i) => (
            <li key={a} data-reveal style={{ ['--i' as string]: i }}>
              <span className="pl-n">{i + 1}</span>
              <b>{t(a)}</b>
              <span>{t(s)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section id="eligibility" className="wrap pl-sec pl-two" aria-labelledby="pl-elig">
        <div>
          <h2 id="pl-elig">{t('payLaterEligibility')}</h2>
          <p className="pl-note">{t('plEligNote')}</p>
        </div>
        <ul className="pl-elig">
          {ELIG.map((k) => (
            <li key={k}>{t(k)}</li>
          ))}
        </ul>
      </section>

      <section id="faq" className="wrap pl-sec pl-two" aria-labelledby="pl-faq">
        <h2 id="pl-faq">{t('payLaterFaq')}</h2>
        <div className="pl-faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{t(q)}</summary>
              <p>{t(a)}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

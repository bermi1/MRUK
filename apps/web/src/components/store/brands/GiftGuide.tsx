import Link from 'next/link';
import { fmt } from '@/lib/format';
import type { MessageKey } from '@/lib/i18n';
import { hasPhoto } from '@/lib/photo';
import type { CategoryView, ProductView } from '@/lib/types';
import { ArrowRightIcon } from '../../icons';
import { SafeImg } from '../SafeImg';

type T = (k: MessageKey, v?: Record<string, string | number>) => string;

/** Who the gift is for, by category (first four the brand can fill are shown). */
const FOR: [cat: string, label: MessageKey][] = [
  ['kitchen', 'xmForCook'],
  ['music-tv', 'xmForMusic'],
  ['music', 'xmForMusic'],
  ['fridges', 'xmForFamily'],
  ['fans', 'xmForCool'],
  ['generators', 'xmForPower'],
  ['washing', 'xmForWash'],
];
const BUDGETS = [100_000, 300_000, 500_000, 1_000_000];

export interface Gift {
  cat: CategoryView;
  label: MessageKey;
  product: ProductView;
  from: number;
}

/** Real, in-stock, priced products with a photo that is not used elsewhere on the page. */
export function pickGifts(cats: CategoryView[], products: ProductView[], used: Set<string>): Gift[] {
  return FOR.flatMap(([id, label]) => {
    const cat = cats.find((c) => c.id === id);
    const ps = products.filter((p) => p.cat === id && p.stock > 0 && p.price > 0);
    const product = ps.filter((p) => hasPhoto(p.img) && !used.has(p.img)).sort((a, b) => b.reviews - a.reviews)[0];
    return cat && product ? [{ cat, label, product, from: Math.min(...ps.map((p) => p.price)) }] : [];
  }).slice(0, 4);
}

/** Christmas gift guide (theme on only): gifts by person, then by budget. No invented offers or dates. */
export function GiftGuide({ brand, gifts, products, t }: { brand: 'mruk' | 'skywood'; gifts: Gift[]; products: ProductView[]; t: T }) {
  if (gifts.length < 2) return null;
  const budgets = BUDGETS.filter((max) => products.filter((p) => p.price > 0 && p.price <= max && p.stock > 0).length >= 3);
  return (
    <section className="xm-gifts" aria-labelledby="xm-gifts-t" data-testid="gift-guide">
      <span className="xm-lights" aria-hidden="true" />
      <div className="wrap">
        <span className="xm-tree" aria-hidden="true">
          <img src={`/img/season/tree-${brand}.webp`} alt="" width={640} height={853} loading="lazy" decoding="async" />
        </span>
        <p className="xm-kicker">{t('xmGreeting')}</p>
        <h2 id="xm-gifts-t">{t('xmGiftsTitle')}</h2>
        <div className="xm-grid" style={{ ['--n' as string]: gifts.length }}>
          {gifts.map((g) => (
            <Link key={g.cat.id} href={`/${brand}/c/${g.cat.id}`} className="xm-gift">
              <span className="xm-gift-art" aria-hidden="true">
                <SafeImg src={g.product.img} alt="" />
              </span>
              <span className="xm-gift-t">{t(g.label)}</span>
              <span className="xm-gift-s">
                {g.cat.name} · {t('fromPrice', { amount: fmt(g.from) })}
              </span>
            </Link>
          ))}
        </div>
        {budgets.length > 0 && (
          <nav className="xm-budgets" aria-label={t('xmByBudget')}>
            <span>{t('xmByBudget')}</span>
            {budgets.map((max) => (
              <Link key={max} href={`/${brand}/shop?max=${max}`}>
                {t('xmUnder', { amount: fmt(max) })} <ArrowRightIcon size={14} />
              </Link>
            ))}
          </nav>
        )}
      </div>
    </section>
  );
}

/** Hero dressing: a pine garland along the top and slow snow. Decorative, never blocks taps; still under prefers-reduced-motion. */
export const HeroDecor = () => (
  <>
    <span className="xm-garland" aria-hidden="true" data-testid="season-garland" />
    <span className="xm-snow" aria-hidden="true">
      <i />
      <i />
    </span>
  </>
);

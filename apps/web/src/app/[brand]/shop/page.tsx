import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { HeaderOffset } from '@/components/store/HeaderOffset';
import { ProductCard } from '@/components/store/brands/ProductCard';
import { ShopControls } from '@/components/store/ShopControls';
import { PayLaterBanner } from '@/components/store/PayLaterBanner';
import { payLaterOn } from '@/server/paylater';
import { fmt } from '@/lib/format';
import type { BrandKey, ProductView } from '@/lib/types';
import { getCompareIds } from '@/server/cart';
import { getBrand, getCategories, getCatalogue, photoFirst } from '@/server/catalog';
import { isPriced } from '@/lib/priced';
import { JsonLd } from '@/components/seo/JsonLd';
import { brandTitle, itemListLd, pageMeta } from '@/server/seo';
import { getT } from '@/server/locale';
import { productLabel } from '@/lib/site';

const PAGE = 24;
const SORTS = ['popular', 'low', 'high', 'new'] as const;
type Sort = (typeof SORTS)[number];

/** Query string: every value optional and bounded; anything invalid falls back to the default. */
const Query = z.object({
  cat: z.string().max(60).regex(/^[a-z0-9-]+$/).optional().catch(undefined),
  sort: z.enum(SORTS).optional().catch(undefined),
  min: z.coerce.number().int().min(0).max(1_000_000_000).optional().catch(undefined),
  max: z.coerce.number().int().min(0).max(1_000_000_000).optional().catch(undefined),
  stock: z.literal('1').optional().catch(undefined),
  n: z.coerce.number().int().min(1).max(50).optional().catch(undefined),
});
type Q = z.infer<typeof Query>;

/** Canonical is the unfiltered list; "?cat=x" is the same list as the category page, so it points there. */
export async function generateMetadata({ params, searchParams }: { params: Promise<{ brand: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { brand: key } = (await params) as { brand: BrandKey };
  const raw = await searchParams;
  const [brand, cats, products, payLater] = await Promise.all([getBrand(key), getCategories(key), getCatalogue(key), payLaterOn(key)]);
  const cat = cats.find((c) => c.id === (Array.isArray(raw.cat) ? raw.cat[0] : raw.cat));
  const lead = products.find((p) => p.img);
  return pageMeta({
    brand,
    path: cat ? `/c/${cat.id}` : '/shop',
    title: cat ? brandTitle(`${cat.name} in Tanzania`, brand.name) : brandTitle('All products and prices in TZS', brand.name),
    description: `All ${products.length} ${brand.name} products: ${cats.map((c) => c.name).join(', ')}. Prices in TZS${payLater ? ', pay in full or monthly' : ''}, delivered across Tanzania.`,
    images: lead ? [{ url: lead.img, alt: productLabel(lead) }] : undefined,
  });
}

function sortList(list: ProductView[], sort: Sort): ProductView[] {
  // Products whose price is still to come always go last (sorts and filters ignore them).
  const last = (l: ProductView[]) => [...l.filter(isPriced), ...l.filter((p) => !isPriced(p))];
  if (sort === 'low') return last([...list].sort((a, b) => a.price - b.price));
  if (sort === 'high') return last([...list].sort((a, b) => b.price - a.price));
  if (sort === 'new') return last([...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  return last(photoFirst([...list].sort((a, b) => b.rating * Math.log10(10 + b.reviews) - a.rating * Math.log10(10 + a.reviews))));
}

/** All products: every visible product with category chips, sort, price range, in-stock filter and load-more, all in the URL. */
export default async function ShopPage({ params, searchParams }: { params: Promise<{ brand: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { brand: key } = (await params) as { brand: BrandKey };
  const raw = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const q: Q = Query.parse({ cat: one(raw.cat), sort: one(raw.sort), min: one(raw.min), max: one(raw.max), stock: one(raw.stock), n: one(raw.n) });
  const [brand, cats, products, cmp, t, payLater] = await Promise.all([getBrand(key), getCategories(key), getCatalogue(key), getCompareIds(key), getT(), payLaterOn(key)]);
  const b = `/${key}`;
  const cat = cats.find((c) => c.id === q.cat);
  const sort: Sort = q.sort ?? 'popular';
  const lo = q.min !== undefined && q.max !== undefined ? Math.min(q.min, q.max) : q.min;
  const hi = q.min !== undefined && q.max !== undefined ? Math.max(q.min, q.max) : q.max;
  // Price and stock filters first, so each category chip can show how many items it holds under them.
  const inRange = products
    .filter((p) => (lo === undefined && hi === undefined) || isPriced(p))
    .filter((p) => lo === undefined || p.price >= lo)
    .filter((p) => hi === undefined || p.price <= hi)
    .filter((p) => !q.stock || (isPriced(p) && p.stock > 0));
  const filtered = inRange.filter((p) => !cat || p.cat === cat.id);
  const countIn = (id: string) => inRange.filter((p) => p.cat === id).length;
  const list = sortList(filtered, sort);
  const pages = q.n ?? 1;
  const shown = list.slice(0, pages * PAGE);
  const perMonth = payLater ? t('perMonthShort') : '';
  const filterOn = lo !== undefined || hi !== undefined || !!q.stock;

  const href = (patch: Partial<Record<keyof Q, string | number | undefined>>) => {
    const cur: Record<string, string | number | undefined> = { cat: cat?.id, sort: sort === 'popular' ? undefined : sort, min: lo, max: hi, stock: q.stock, ...patch };
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(cur)) if (v !== undefined && v !== '') u.set(k, String(v));
    const s = u.toString();
    return s ? `${b}/shop?${s}` : `${b}/shop`;
  };
  const sortLabel: Record<Sort, string> = { popular: t('sortPopular'), low: t('sortLow'), high: t('sortHigh'), new: t('sortNew') };
  const prices = products.filter(isPriced).map((p) => p.price);
  const floor = prices.length ? Math.min(...prices) : 0;
  const ceil = prices.length ? Math.max(...prices) : 0;

  return (
    <div className={`wrap shop shop-${key}`}>
      <JsonLd data={{ '@context': 'https://schema.org', ...itemListLd(brand, cat ? cat.name : `${brand.name} products`, shown) }} />
      <header className="shop-head">
        <h1 className="shop-title">{cat ? cat.name : t('shopTitle')}</h1>
        <p className="shop-sub">{t(payLater ? 'shopSub' : 'shopSubNoPl', { n: filtered.length })}</p>
      </header>

      <HeaderOffset />
      {/* One toolbar, sticky right under the site header: category filter chips (with counts), sort and filters. */}
      <div className="shop-bar">
        <nav className="shop-chips nsb" aria-label={t('categories')}>
          <Link href={href({ cat: undefined, n: undefined })} scroll={false} className={`shop-chip ${!cat ? 'on' : ''}`} aria-current={!cat ? 'page' : undefined}>
            {t('allFilter')} <span className="shop-chip-n">{inRange.length}</span>
          </Link>
          {cats.map((c) => (
            <Link key={c.id} href={href({ cat: c.id, n: undefined })} scroll={false} className={`shop-chip ${cat?.id === c.id ? 'on' : ''}`} aria-current={cat?.id === c.id ? 'page' : undefined}>
              {c.short} <span className="shop-chip-n">{countIn(c.id)}</span>
            </Link>
          ))}
        </nav>
        <ShopControls
          sort={sort}
          sorts={SORTS.map((x) => [x, sortLabel[x]])}
          cat={cat?.id}
          min={lo}
          max={hi}
          stock={!!q.stock}
          floor={floor}
          ceil={ceil}
          clearHref={href({ min: undefined, max: undefined, stock: undefined, n: undefined })}
          labels={{ sortBy: t('sortBy'), sortFilter: t('sortFilter'), filters: t('filters'), priceRange: t('priceRange'), minPrice: t('minPrice'), maxPrice: t('maxPrice'), inStockOnly: t('inStockOnly'), apply: t('applyFilters'), clear: t('clearFilters'), close: t('close') }}
        />
      </div>

      {filterOn && (
        <p className="shop-active">
          {lo !== undefined && <span className="shop-tag">{t('fromPrice', { amount: fmt(lo) })}</span>}
          {hi !== undefined && <span className="shop-tag">≤ {fmt(hi)}</span>}
          {q.stock && <span className="shop-tag">{t('inStockOnly')}</span>}
          <Link href={href({ min: undefined, max: undefined, stock: undefined, n: undefined })} scroll={false} className="shop-tag-clear">
            {t('clearFilters')}
          </Link>
        </p>
      )}

      {shown.length === 0 ? (
        <div className="shop-empty">
          <p>{t('noMatches')}</p>
          <Link href={`${b}/shop`} className="shop-tag-clear">
            {t('clearFilters')}
          </Link>
        </div>
      ) : (
        <div className="shop-grid" data-testid="shop-grid">
          {shown.map((p) => (
            <ProductCard key={p.id} p={p} brand={key} inCompare={cmp.includes(p.id)} badge={p.stock <= 0 ? t('outOfStock') : p.tag || undefined} perMonth={perMonth} ask={{ whatsapp: brand.whatsapp, brandName: brand.name }} />
          ))}
        </div>
      )}

      <div className="shop-more">
        <p aria-live="polite">{t('showingNofM', { n: shown.length, total: list.length })}</p>
        {shown.length < list.length && (
          <Link href={href({ n: pages + 1 })} scroll={false} className="btn btn-outline">
            {t('loadMore')}
          </Link>
        )}
      </div>
      {payLater && <PayLaterBanner brand={key} title={t('salaryAdvance')} sub={t('swAdvanceBody')} cta={t('payLaterHow')} href={`${b}/pay-later`} />}
    </div>
  );
}

import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { revalidateTag, unstable_cache } from 'next/cache';
import { prisma } from '@bt/db';
import { LISTABLE, LISTABLE_PRICED, isListable } from './listable';
import { isPriced } from '@/lib/priced';
import { bundlePrice, salePrice, type CompareFacts } from '@bt/core';
import { SOCIAL_KEYS } from '@/lib/types';
import type { AboutView, BrandKey, BrandView, CategoryView, CmsView, HeroSlide, ProductView, SocialLinks } from '@/lib/types';

export const BRAND_KEYS: BrandKey[] = ['mruk', 'skywood'];

export function isBrandKey(v: string): v is BrandKey {
  return v === 'mruk' || v === 'skywood';
}

/**
 * Catalogue reads are cached across requests (the database is a network hop away).
 * Admin changes call refreshCatalog(); the time limit is a safety net for stock
 * changes made by checkout, which re-checks stock in the database anyway.
 */
export const CATALOG_TAG = 'catalog';
const CATALOG_TTL = 60;
const cached = <A extends unknown[], R>(fn: (...a: A) => Promise<R>, key: string) => unstable_cache(fn, [key], { tags: [CATALOG_TAG], revalidate: CATALOG_TTL });

const loadBrand = cached(async (key: BrandKey) => prisma.brand.findUnique({ where: { key } }), 'brand');

export const getBrand = cache(async (key: string): Promise<BrandView> => {
  if (!isBrandKey(key)) notFound();
  const b = await loadBrand(key);
  if (!b) notFound();
  const t = b.tokens as Record<string, string>;
  return {
    key,
    name: b.name,
    legal: b.legal,
    domain: b.domain,
    tagline: b.tagline,
    whatsapp: b.whatsapp,
    supportEmail: b.supportEmail,
    heroImg: b.heroImg,
    primary: t.primary!,
    dark: t.dark!,
    soft: t.soft!,
    ink: t.ink!,
    accent: t.accent!,
    hi: t.hi!,
    r: t.r!,
    rs: t.rs!,
    head: t.head!,
    track: t.track!,
    logo: t.logo || `/brand/${key}.png`,
  };
});

export const getCategories = cache(
  cached(async (brand: BrandKey): Promise<CategoryView[]> => {
  const cats = await prisma.category.findMany({ where: { brandKey: brand }, orderBy: { sort: 'asc' }, include: { _count: { select: { products: { where: LISTABLE } } }, products: { where: LISTABLE, select: { images: true }, orderBy: { price: 'desc' }, take: 12 } } });
  // A category with no published products (e.g. one holding only drafts) stays out of the store until one goes live.
  // No category picture set: use its best product photo (own photos first), so every tile shows a real picture.
  const photo = (c: (typeof cats)[number]) => {
    const imgs = c.products.map((p) => p.images[0] ?? '').filter(Boolean);
    return imgs.find((i) => i.startsWith('/img/')) ?? imgs[0] ?? '';
  };
  return cats.filter((c) => c._count.products > 0).map((c) => ({ id: c.slug, name: c.name, short: c.short, img: c.img || photo(c), video: c.video, videoPoster: c.videoPoster, subs: c.subs, count: c._count.products }));
  }, 'categories'),
);

type DbProduct = Awaited<ReturnType<typeof prisma.product.findMany<{ include: { category: true } }>>>[number];

export function toView(p: DbProduct): ProductView {
  return {
    id: p.id,
    brand: p.brandKey as BrandKey,
    cat: p.category.slug,
    catName: p.category.name,
    sub: p.sub,
    model: p.model,
    name: p.name,
    price: p.price,
    listPrice: p.price,
    off: 0,
    stock: p.stock,
    features: p.features,
    description: p.description,
    specs: Array.isArray(p.specs) ? (p.specs as { label: string; value: string }[]) : [],
    img: p.images[0] ?? '',
    images: p.images,
    video: p.video,
    tag: p.tag,
    rating: p.rating,
    reviews: p.reviews,
    hidden: p.hidden,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

const loadProducts = cached(async (brand: BrandKey): Promise<ProductView[]> => {
  const ps = (await prisma.product.findMany({ where: { brandKey: brand, ...LISTABLE }, include: { category: true }, orderBy: [{ createdAt: 'asc' }] })).filter(isListable);
  return ps.map(toView);
}, 'products');

/** Published products that have no photo yet (not sold online): listed as text on their category page so shoppers can enquire. */
const loadShowroomOnly = cached(
  async (brand: BrandKey) =>
    (await prisma.product.findMany({ where: { brandKey: brand, hidden: false, images: { isEmpty: true } }, select: { id: true, name: true, model: true, price: true, category: { select: { slug: true } } }, orderBy: { price: 'asc' } })).map((p) => ({ id: p.id, name: p.name, model: p.model, price: p.price, cat: p.category.slug })),
  'showroom-only',
);

export async function getShowroomOnly(brand: BrandKey, cat: string) {
  return (await loadShowroomOnly(brand)).filter((p) => p.cat === cat);
}

/**
 * These products straight from the database (not the 60 s catalogue cache), with live deals
 * applied, plus their updatedAt. Used by the AI compare so an admin edit to features or
 * price is reflected in the next verdict.
 */
export async function getProductsLive(brand: BrandKey, ids: string[]): Promise<{ view: ProductView; updatedAt: Date }[]> {
  const [rows, promos] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: ids }, brandKey: brand, ...LISTABLE_PRICED }, include: { category: true } }),
    loadFlashPromos(brand),
  ]);
  const deals = liveDeals(promos);
  return ids
    .map((id) => rows.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => {
      const v = toView(r);
      const off = deals.get(v.id) ?? 0;
      return { view: off ? { ...v, off, price: salePrice(v.price, off) } : v, updatedAt: r.updatedAt };
    });
}

/** Live flash-deal percentage per product (deals past their end time are ignored). */
function liveDeals(promos: { productId: string | null; percent: number; endsAt: string | null }[], now = Date.now()): Map<string, number> {
  const m = new Map<string, number>();
  for (const pr of promos) if (pr.productId && !m.has(pr.productId) && (!pr.endsAt || new Date(pr.endsAt).getTime() > now)) m.set(pr.productId, pr.percent);
  return m;
}

/**
 * Storefront products with the price the customer actually pays. Flash deals are applied
 * here, once, so cards, search, compare, the AI and the cart all agree (the cart applies
 * the same rule from the database at checkout).
 */
const withDeals = async (brand: BrandKey): Promise<ProductView[]> => {
  const [ps, promos] = await Promise.all([loadProducts(brand), loadFlashPromos(brand)]);
  const deals = liveDeals(promos);
  return ps.map((p) => {
    const off = isPriced(p) ? deals.get(p.id) ?? 0 : 0;
    return off ? { ...p, off, listPrice: p.price, price: salePrice(p.price, off) } : p;
  });
};

/** Priced products only (deals, bundles, best sellers, cart suggestions, compare, AI, Pay Later, feeds). */
export const getProducts = cache(async (brand: BrandKey): Promise<ProductView[]> => (await withDeals(brand)).filter(isPriced));

/** Everything the store shows, including photographed products whose price is still to come (grids, search, product page, sitemap). */
export const getCatalogue = cache(async (brand: BrandKey): Promise<ProductView[]> => withDeals(brand));

export const getAllProducts = cache(async (): Promise<ProductView[]> => {
  const [a, b] = await Promise.all([getProducts('mruk'), getProducts('skywood')]);
  return [...a, ...b];
});

/**
 * One product with live stock. Lists use the cached catalogue, but the product page reads
 * stock (and hidden) from the database so a restock or sale shows at once, also on the
 * other brand's deployment whose cache an admin action cannot clear.
 */
export const getProduct = cache(async (brand: BrandKey, id: string): Promise<ProductView> => {
  const p = (await getCatalogue(brand)).find((x) => x.id === id);
  if (!p) notFound();
  const live = await prisma.product.findFirst({ where: { id, brandKey: brand }, select: { stock: true, hidden: true } });
  if (!live || live.hidden) notFound();
  return live.stock === p.stock ? p : { ...p, stock: live.stock };
});

/** Sort products that have a photo first (prototype "popular" order). */
export function photoFirst<T extends { img: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => Number(!!b.img) - Number(!!a.img));
}

/** Kiswahili shopping words → catalogue (English) words, so "friji" or "jiko" finds products. */
const SW_TERMS: Record<string, string[]> = {
  friji: ['fridge', 'refrigerator'],
  jokofu: ['fridge', 'refrigerator'],
  friza: ['freezer'],
  televisheni: ['tv', 'television'],
  runinga: ['tv', 'television'],
  tv: ['tv', 'television'],
  jiko: ['cooker', 'stove', 'hob', 'oven'],
  oveni: ['oven'],
  feni: ['fan'],
  pangaboi: ['fan'],
  kiyoyozi: ['air conditioner', 'conditioner', 'ac'],
  jenereta: ['generator'],
  pampu: ['pump'],
  maji: ['water'],
  spika: ['speaker'],
  redio: ['radio'],
  muziki: ['music', 'speaker', 'sound'],
  blenda: ['blender'],
  birika: ['kettle'],
  pasi: ['iron'],
  kufulia: ['washing', 'washer'],
  dobi: ['washing', 'washer'],
  microwave: ['microwave'],
  mikrowevu: ['microwave'],
};

export function searchProducts(products: ProductView[], q: string): ProductView[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return products.filter((p) => {
    const t = `${p.model} ${p.name} ${p.sub} ${p.catName} ${p.features.join(' ')}`.toLowerCase();
    return terms.every((x) => t.includes(x) || (SW_TERMS[x] ?? []).some((s) => t.includes(s)));
  });
}

export function toFacts(p: ProductView): CompareFacts {
  return { id: p.id, brand: p.brand, model: p.model, name: p.name, category: p.catName, sub: p.sub, price: p.price, listPrice: p.listPrice, stock: p.stock, features: p.features, description: p.description, specs: p.specs, rating: p.rating, reviews: p.reviews };
}

// CMS --------------------------------------------------------------------------

const loadCmsBlocks = cached(async (brand: BrandKey) => (await prisma.cmsBlock.findMany({ where: { brandKey: brand } })).map((b) => ({ key: b.key, json: b.json })), 'cms');

/** Safe link for a CMS button: store-relative path or https URL only (no javascript:, no protocol-relative). */
export function safeHref(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  return /^\/(?!\/)[^\s]*$/.test(s) || /^https:\/\/[^\s]+$/.test(s) ? s : '';
}

/** Hero media must be one of our own uploaded public files. */
export function safeMedia(v: unknown): string {
  return typeof v === 'string' && /^\/api\/files\/public\/[a-z0-9][a-z0-9/_.-]{0,200}$/i.test(v) && !v.includes('..') ? v : '';
}

/** Fill the optional hero fields with safe defaults so older CMS rows keep working. */
export function heroDefaults(h: Partial<HeroSlide>): Required<HeroSlide> {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    pid: str(h.pid),
    eyebrow: str(h.eyebrow),
    title: str(h.title),
    sub: str(h.sub),
    img: str(h.img),
    cta: str(h.cta).slice(0, 40),
    href: safeHref(h.href),
    price: typeof h.price === 'number' && Number.isFinite(h.price) && h.price >= 0 ? Math.round(h.price) : null,
    imgMobile: str(h.imgMobile),
    layout: h.layout === 'photo' ? 'photo' : 'product',
    theme: h.theme === 'light' ? 'light' : 'dark',
    align: h.align === 'center' || h.align === 'right' ? h.align : 'left',
    focal: typeof h.focal === 'string' && /^\d{1,3}% \d{1,3}%$/.test(h.focal.trim()) ? h.focal.trim() : '50% 50%',
    video: safeMedia(h.video),
    videoPoster: safeMedia(h.videoPoster),
    audio: safeMedia(h.audio),
  };
}

/** Only https profile links are shown. */
function socialLinks(v: unknown): SocialLinks {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(SOCIAL_KEYS.map((k) => [k, typeof o[k] === 'string' && /^https:\/\/[^\s]+$/.test(o[k] as string) ? (o[k] as string) : ''])) as SocialLinks;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const rows = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').slice(0, max) : []);

/** About block with safe shapes: whatever is stored, the page gets plain strings and same-site or https images. */
/** Seasonal offer block; default (no block yet) is a general Christmas invitation to the deals page, no prices or percentages. */
export function offerView(v: unknown, brand: BrandKey): CmsView['offer'] {
  const o = (v && typeof v === 'object' ? v : null) as Record<string, unknown> | null;
  const href = (x: unknown) => (typeof x === 'string' && /^\/(?!\/)[\w\-/?=&.]*$/.test(x) ? x : `/${brand}/deals`);
  const img = (x: unknown) => (typeof x === 'string' && /^(\/(?!\/)|https:\/\/)[^\s]+$/.test(x) ? x : '');
  if (!o) return { on: true, eyebrow: 'Christmas offer', title: 'Christmas offers are here', sub: "Subscribe for early access to this season's deals and new arrivals.", cta: 'See the offers', href: `/${brand}/deals`, img: '' };
  return { on: o.on !== false, eyebrow: str(o.eyebrow, 40), title: str(o.title, 90), sub: str(o.sub, 200), cta: str(o.cta, 30) || 'See the offers', href: href(o.href), img: img(o.img) };
}

export function aboutView(v: unknown): AboutView {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const img = (x: unknown) => (typeof x === 'string' && /^(\/(?!\/)|https:\/\/)[^\s]+$/.test(x) ? x : '');
  return {
    headline: str(o.headline, 120),
    intro: str(o.intro, 400),
    story: str(o.story, 4000),
    facts: rows(o.facts, 8).map((f) => ({ label: str(f.label, 40), value: str(f.value, 60) })).filter((f) => f.label && f.value),
    activities: rows(o.activities, 12).map((a) => ({ title: str(a.title, 80), text: str(a.text, 400) })).filter((a) => a.title),
    awards: rows(o.awards, 12).map((a) => ({ title: str(a.title, 120), org: str(a.org, 120), year: str(a.year, 20), recipient: str(a.recipient, 120), img: img(a.img) })).filter((a) => a.title),
    leaders: rows(o.leaders, 12).map((l) => ({ name: str(l.name, 80), role: str(l.role, 80), bio: str(l.bio, 500), img: img(l.img) })).filter((l) => l.name),
    eyebrow: str(o.eyebrow, 80),
    mission: str(o.mission, 400),
    vision: str(o.vision, 400),
    values: rows(o.values, 6).map((v) => ({ title: str(v.title, 80), text: str(v.text, 300) })).filter((v) => v.title),
    visit: str(o.visit, 600),
    closing: str(o.closing, 160),
  };
}

export const getCms = cache(async (brand: BrandKey): Promise<CmsView> => {
  const blocks = await loadCmsBlocks(brand);
  const m = Object.fromEntries(blocks.map((b) => [b.key, b.json])) as Record<string, unknown>;
  return {
    announcement: (m.announcement as string) ?? '',
    hero: (Array.isArray(m.hero) ? (m.hero as Partial<HeroSlide>[]) : []).map(heroDefaults),
    megaPromo: (m.megaPromo as CmsView['megaPromo']) ?? { eyebrow: '', title: '', cta: '', cat: '' },
    offer: offerView(m.offer, brand),
    deals: (m.deals as CmsView['deals']) ?? [],
    seo: (m.seo as CmsView['seo']) ?? { title: '', desc: '', img: '' },
    hot: (m.hot as string[]) ?? [],
    social: socialLinks(m.social),
    about: aboutView(m.about),
  };
});

export interface BundleView {
  title: string;
  save: number;
  tag: string;
  items: ProductView[];
  was: number;
  now: number;
}

export async function getBundles(brand: BrandKey): Promise<BundleView[]> {
  const [cms, products] = await Promise.all([getCms(brand), getProducts(brand)]);
  return cms.deals
    .map((d) => {
      const items = d.items.map((id) => products.find((p) => p.id === id)).filter((p): p is ProductView => !!p);
      const { was, now } = bundlePrice(items.map((p) => p.price), d.save);
      return { title: d.title, save: d.save, tag: d.tag ?? 'Bundle', items, was, now };
    })
    .filter((b) => b.items.length);
}

const loadFlashPromos = cached(
  async (brand: BrandKey) =>
    (await prisma.promotion.findMany({ where: { brandKey: brand, kind: 'flash', active: true }, orderBy: { createdAt: 'asc' } })).map((p) => ({ productId: p.productId, percent: p.percent, endsAt: p.endsAt?.toISOString() ?? null })),
  'flash',
);

export interface FlashDeal extends ProductView {
  off: number;
  dealPrice: number;
  /** Promotion end (ISO), null = open-ended. */
  dealEndsAt: string | null;
}

/** Live flash deals in promotion order. price = list price, dealPrice = what the customer pays. */
export async function getFlashDeals(brand: BrandKey): Promise<FlashDeal[]> {
  const [promos, products] = await Promise.all([loadFlashPromos(brand), getProducts(brand)]);
  const seen = new Set<string>();
  return promos
    .map((pr) => {
      const p = products.find((x) => x.id === pr.productId);
      if (!p || !p.off || seen.has(p.id)) return null;
      seen.add(p.id);
      return { ...p, price: p.listPrice, dealPrice: p.price, dealEndsAt: pr.endsAt };
    })
    .filter((x): x is FlashDeal => !!x);
}

const loadSuppliers = cached(async () => prisma.supplier.findMany({ orderBy: [{ city: 'asc' }, { area: 'asc' }] }), 'suppliers');

export async function getSuppliers(brand?: BrandKey) {
  const all = await loadSuppliers();
  return brand ? all.filter((s) => s.brands.includes(brand)) : all;
}

/** Call after any change the storefront shows (catalogue, prices, stock, CMS, promotions). */
export function refreshCatalog() {
  revalidateTag(CATALOG_TAG);
}

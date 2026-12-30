/**
 * Seed the database from the design handoff (handoff/design/brand-data.js),
 * plus staff roles, demo orders, Salary Advance applications and tickets so
 * every admin screen has realistic data. Safe to re-run: it clears and reloads.
 *
 *   pnpm db:seed
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  ADVANCE_TERMS,
  deliveryFee,
  orderNumber,
  settlementBatchDate,
  settlementDueBy,
  REGIONS,
  PENDING_ROLE,
  ROLE_DEFS,
  type OrderStatus,
  type PaymentMethod,
  pointsForOrder,
  routeEvent,
  type TaskEvent,
  type TaskSpec,
} from '@bt/core';
import { encrypt, hashPassword, prisma } from './index';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');

interface RawProduct {
  id: string;
  brand: string;
  cat: string;
  sub: string;
  model: string;
  name: string;
  price: number;
  stock: number;
  features: string[];
  img: string;
  /** Gallery, front shot first (set for every product by brand-data.js). */
  images?: string[];
  tag: string;
  /** Draft products (client photo/spec pack): hidden, price 0 and stock 0 until staff publish them. */
  hidden?: boolean;
  draft?: boolean;
  /** Was a draft until the 2026 retail price list gave it a price: seeded like a draft (no demo rating, stock 0) but published when it has a photo. */
  fromDraft?: boolean;
  description?: string;
  specs?: { label: string; value: string }[];
}

/** Text the AI retrieval index stores for a product (same fields as the admin editor). */
const embeddingText = (p: RawProduct, catName = '') =>
  [p.model, p.name, p.sub, catName, ...p.features, p.description ?? '', ...(p.specs ?? []).map((s) => `${s.label}: ${s.value}`)].filter(Boolean).join(' | ');

/** Evaluate the prototype's brand-data.js in a sandbox and read its catalogue. */
function loadHandoff() {
  const src = readFileSync(resolve(root, 'handoff/design/brand-data.js'), 'utf8');
  const store: Record<string, string> = {};
  const sandbox: Record<string, unknown> = {
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v), removeItem: (k: string) => delete store[k] },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    CustomEvent: class {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);
  const BT = sandbox.BT as {
    BRANDS: Record<string, Record<string, string>>;
    CATS: Record<string, { id: string; name: string; short: string; img: string; subs: string[] }[]>;
    SUPPLIERS: { name?: string; city: string; area: string; type: string; phone: string; hours: string; lat: number; lng: number; brands: string[] }[];
    cms: (b: string) => Record<string, unknown>;
    productsAll: (b: string) => RawProduct[];
  };
  return BT;
}

/** Local copies of the Mr UK product photos shipped with the design (Skywood photos come from brand-data.js). */
/** Products with a local photo but none in brand-data.js (the Mr UK drive photos now cover both former entries). */
const LOCAL_IMAGES: Record<string, string> = {};

/** Replace the customer-facing product name in seeded CMS copy. */
function payLaterCopy<T>(v: T): T {
  if (typeof v === 'string') return v.replace(/Azania Bank Salary Advance/g, 'Pay Later by Azania Bank').replace(/Salary Advance/g, 'Pay Later') as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, payLaterCopy(x)])) as T;
  return v;
}

const BRAND_LOGO = { mruk: '/brand/mruk.png', skywood: '/brand/skywood.png' } as const;

// Deterministic pseudo-random numbers so the demo data is stable between runs.
let seed = 20261007;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;

const CUSTOMERS = [
  ['Neema Mushi', '+255754000214', 'Dar es Salaam', 'University of Dar es Salaam', 'Lecturer', 1_800_000],
  ['John Kimaro', '+255713441902', 'Arusha', 'Arusha City Council', 'Engineer', 1_400_000],
  ['Asha Said', '+255777210554', 'Zanzibar', 'Zanzibar Revenue Board', 'Revenue officer', 1_600_000],
  ['Peter Lyimo', '+255684330118', 'Mwanza', 'Bugando Hospital', 'Clinical officer', 1_300_000],
  ['Fatma Ali', '+255765902331', 'Dar es Salaam', 'TANESCO', 'Accountant', 1_700_000],
  ['David Mrema', '+255755118700', 'Dodoma', 'Dodoma City Council', 'Planner', 1_250_000],
  ['Grace Mollel', '+255712600481', 'Arusha', 'NHIF', 'Officer', 1_350_000],
  ['Hamisi Juma', '+255786021993', 'Mbeya', 'TPA', 'Supervisor', 1_150_000],
  ['Rehema Nyerere', '+255744512090', 'Dodoma', 'Ministry of Health', 'Nurse', 1_200_000],
  ['Joseph Mtui', '+255715900321', 'Dar es Salaam', 'TANESCO', 'Technician', 1_100_000],
  ['Upendo Massawe', '+255769220145', 'Arusha', 'NHIF', 'Claims officer', 1_050_000],
  ['Baraka Temba', '+255622781004', 'Dar es Salaam', 'TPA', 'Pilot', 2_600_000],
  ['Mariam Kessy', '+255658113402', 'Dar es Salaam', 'Muhimbili Hospital', 'Doctor', 3_100_000],
  ['Elia Swai', '+255743550019', 'Mwanza', 'TRA', 'Auditor', 1_900_000],
] as const;

/** Demo support tickets created by the fresh seed (TK-4100…), also used by the one-time production reset. */
const DEMO_TICKETS = [
  ['mruk', 'Repair', 'Neema Mushi', '+255754000214', 'mruk-uk-f275-58-5di0wd', 'Fridge is not cooling on the bottom shelf since yesterday.', 'new'],
  ['skywood', 'Installation', 'John Kimaro', '+255713441902', 'skywood-csdc-12k', 'Need installation for the 12,000 BTU AC in Arusha.', 'open'],
  ['mruk', 'Warranty claim', 'Hamisi Juma', '+255786021993', 'mruk-uk-g3500q', 'Generator stops after 2 hours of running.', 'new'],
  ['skywood', 'Delivery', 'Peter Lyimo', '+255684330118', 'skywood-s-06', 'When will my order arrive in Mwanza?', 'resolved'],
] as const;

/** Demo marketing subscribers created by the fresh seed, also used by the one-time production reset. */
const DEMO_SUBS = [
  ['mruk', 'Neema Mushi', '+255754000214', '', 'footer', 3, true],
  ['mruk', 'Fatma Ali', '+255765902331', 'fatma.ali@example.co.tz', 'checkout', 8, true],
  ['mruk', 'Baraka Temba', '+255622781004', '', 'home', 15, true],
  ['mruk', 'Zuhura Omari', '+255718300412', 'zuhura@example.co.tz', 'signup', 22, true],
  ['mruk', 'Khamis Abdallah', '+255677120998', '', 'footer', 38, true],
  ['mruk', 'Lucy Shirima', '', 'lucy.shirima@example.co.tz', 'home', 45, true],
  ['mruk', 'Omari Said', '+255759004127', '', 'footer', 50, false],
  ['skywood', 'John Kimaro', '+255713441902', '', 'footer', 2, true],
  ['skywood', 'Mariam Kessy', '+255658113402', 'mariam.kessy@example.co.tz', 'checkout', 9, true],
  ['skywood', 'Salome Mrema', '+255746551203', '', 'home', 19, true],
  ['skywood', 'Abdul Rashid', '', 'abdul.rashid@example.co.tz', 'signup', 41, true],
] as const;

const brandTokens = (b: Record<string, string>, key: 'mruk' | 'skywood') => ({ primary: b.primary, dark: b.dark, soft: b.soft, ink: b.ink, accent: b.accent, hi: b.hi, r: b.r, rs: b.rs, head: b.head, track: b.track, logo: BRAND_LOGO[key] });

/**
 * Roles on a live database follow ROLE_DEFS (packages/core/src/roles.ts): missing roles are created and names
 * kept current. The 2026-11 restructure (nine roles) resets every role's permissions once, then later deploys
 * only ever add permissions, never removing what an Admin set.
 */
async function syncRolePermissions() {
  const done = await prisma.setting.findUnique({ where: { key: 'roles.v3' } });
  for (const def of ROLE_DEFS) {
    const r = await prisma.role.findUnique({ where: { id: def.id } });
    if (!r) {
      await prisma.role.create({ data: { id: def.id, name: def.name, permissions: [...def.permissions] } });
      console.log(`Role ${def.id} (${def.name}) created.`);
      continue;
    }
    // A pack staff edited in Admin › Settings keeps its name and permissions.
    if (r.editedAt) continue;
    const permissions = done || r.permissions.includes('*') ? [...r.permissions, ...def.permissions.filter((p) => !r.permissions.includes(p))] : [...def.permissions];
    if (r.name !== def.name || permissions.join() !== r.permissions.join()) {
      await prisma.role.update({ where: { id: def.id }, data: { name: def.name, permissions: def.permissions.includes('*') ? ['*'] : permissions } });
      console.log(`Role ${def.id}: now ${def.name}.`);
    }
  }
  // Holding role for invited staff whose role is assigned later (no permissions).
  await prisma.role.upsert({ where: { id: PENDING_ROLE.id }, create: { id: PENDING_ROLE.id, name: PENDING_ROLE.name, description: PENDING_ROLE.description, permissions: [] }, update: {} });
  if (!done) {
    await prisma.setting.create({ data: { key: 'roles.v3', value: { at: new Date().toISOString() } } });
    await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'roles.restructure', entity: 'Role', entityId: 'all', diff: { roles: ROLE_DEFS.map((r) => r.name) } } });
  }
}

/**
 * Images we may replace on a live database: empty, the old www.skywood.co.tz photos (that domain no
 * longer resolves), or the one placeholder this seed used to ship. Anything else (an /api/files/…
 * upload or any URL a staff member typed in the admin) is left exactly as it is.
 */
const LEGACY_SKYWOOD_IMAGES = new Set(['/img/products/skywood-sk6031ges-cooker.webp']);
const isReplaceableSkywoodImage = (u: string) => !u.trim() || /^https?:\/\/(www\.)?skywood\.co\.tz\//i.test(u.trim()) || LEGACY_SKYWOOD_IMAGES.has(u.trim());
/** Mr UK: empty, a photo hot-linked from www.mruk.co.tz, one of the two placeholders this seed used to ship, or an earlier official photo set. */
const LEGACY_MRUK_IMAGES = new Set(['/img/products/mruk-french-fridge.webp', '/img/products/mruk-g3500q-generator.webp']);
const isReplaceableMrukImage = (u: string) => !u.trim() || /^https?:\/\/(www\.)?mruk\.co\.tz\//i.test(u.trim()) || LEGACY_MRUK_IMAGES.has(u.trim()) || u.trim().startsWith('/img/products/mruk/');
const isReplaceable = (brand: 'mruk' | 'skywood') => (brand === 'mruk' ? isReplaceableMrukImage : isReplaceableSkywoodImage);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Skywood products added to brand-data.js after launch: created on live databases when missing. */
const ADDED_SKYWOOD_PRODUCTS: string[] = [];

/** Bring the official brand photos to a live database without touching photos staff uploaded. */
async function syncBrandPhotos(BT: ReturnType<typeof loadHandoff>, key: 'mruk' | 'skywood') {
  const ok = isReplaceable(key);
  const label = key === 'mruk' ? 'Mr UK' : 'Skywood';
  const audit = (entity: string, entityId: string) => prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'catalogue.photos.sync', entity, entityId } });
  let products = 0, cats = 0, created = 0, kept = 0;
  const b = BT.BRANDS[key]!;
  const brand = await prisma.brand.findUnique({ where: { key }, select: { heroImg: true } });
  if (brand && b.heroImg && brand.heroImg !== b.heroImg && ok(brand.heroImg)) {
    await prisma.brand.update({ where: { key }, data: { heroImg: b.heroImg } });
    await audit('Brand', key);
    console.log(`  ${label} brand hero image updated.`);
  }
  for (const c of BT.CATS[key]!) {
    const row = await prisma.category.findUnique({ where: { id: `${key}-${c.id}` }, select: { img: true } });
    if (!row || !c.img || row.img === c.img) continue;
    if (!ok(row.img)) { kept++; continue; }
    await prisma.category.update({ where: { id: `${key}-${c.id}` }, data: { img: c.img } });
    await audit('Category', `${key}-${c.id}`);
    cats++;
  }
  for (const p of BT.productsAll(key)) {
    const want = p.images?.length ? p.images : p.img ? [p.img] : [];
    const row = await prisma.product.findUnique({ where: { id: p.id }, select: { images: true } });
    if (!row) {
      if (!ADDED_SKYWOOD_PRODUCTS.includes(p.id)) continue; // removed on purpose by staff: never resurrect
      const cat = await prisma.category.findUnique({ where: { id: `${key}-${p.cat}` }, select: { id: true } });
      if (!cat) { console.warn(`  Skipped new product ${p.id}: category ${key}-${p.cat} missing.`); continue; }
      await prisma.product.create({ data: { id: p.id, brandKey: key, categoryId: cat.id, sub: p.sub, model: p.model, name: p.name, price: p.price, stock: p.stock, features: p.features, images: want, tag: p.tag, embedding: { create: { text: [p.model, p.name, p.sub, ...p.features].join(' | ') } } } });
      await audit('Product', p.id);
      created++;
      continue;
    }
    // No official photo for this model yet: drop links to the dead site so the store shows its placeholder.
    if (!want.length) {
      if (key === 'skywood' && row.images.length && row.images.every((u) => /^https?:\/\/(www\.)?skywood\.co\.tz\//i.test(u.trim()))) {
        await prisma.product.update({ where: { id: p.id }, data: { images: [] } });
        await audit('Product', p.id);
        products++;
      }
      continue;
    }
    if (sameList(row.images, want)) continue;
    if (!row.images.every(ok)) { kept++; continue; }
    await prisma.product.update({ where: { id: p.id }, data: { images: want } });
    await audit('Product', p.id);
    products++;
  }
  console.log(`${label} photos: ${products} product(s) and ${cats} categor${cats === 1 ? 'y' : 'ies'} updated, ${created} product(s) created, ${kept} kept (staff photos).`);
}

/**
 * Draft products (client photo/spec packs) on a live database: add missing categories (a category shows in the store
 * only once it has a published product) and sub-categories, then create each
 * draft that is missing. Drafts are created hidden with price 0 and stock 0. Existing products are never changed
 * (whoever created them), a draft is skipped when the brand already has a product with the same model, and a draft
 * staff deleted is not created again (its creation is remembered in the audit log). Idempotent.
 */
async function syncBrandDrafts(BT: ReturnType<typeof loadHandoff>, key: 'mruk' | 'skywood') {
  let subs = 0, created = 0, skipped = 0, newCats = 0;
  for (const [i, c] of BT.CATS[key]!.entries()) {
    const row = await prisma.category.findUnique({ where: { id: `${key}-${c.id}` }, select: { subs: true } });
    if (!row) {
      await prisma.category.create({ data: { id: `${key}-${c.id}`, brandKey: key, slug: c.id, name: c.name, short: c.short, img: c.img, subs: c.subs, sort: i } });
      await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'catalogue.category.create', entity: 'Category', entityId: `${key}-${c.id}`, diff: { name: c.name } } });
      newCats++;
      continue;
    }
    const missing = c.subs.filter((s) => !row.subs.includes(s));
    if (!missing.length) continue;
    await prisma.category.update({ where: { id: `${key}-${c.id}` }, data: { subs: [...row.subs, ...missing] } });
    await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'catalogue.subs.sync', entity: 'Category', entityId: `${key}-${c.id}`, diff: { added: missing } } });
    subs += missing.length;
  }
  const cats = new Map(BT.CATS[key]!.map((c) => [c.id, c.name]));
  for (const p of BT.productsAll(key).filter((x) => x.draft)) {
    if (await prisma.product.findUnique({ where: { id: p.id }, select: { id: true } })) continue;
    const sameModel = await prisma.product.findFirst({ where: { brandKey: key, model: { equals: p.model, mode: 'insensitive' } }, select: { id: true } });
    const deleted = await prisma.auditLog.findFirst({ where: { action: 'catalogue.draft.create', entity: 'Product', entityId: p.id }, select: { id: true } });
    const cat = await prisma.category.findUnique({ where: { id: `${key}-${p.cat}` }, select: { id: true } });
    if (sameModel || deleted || !cat) { skipped++; continue; }
    await prisma.product.create({
      data: { id: p.id, brandKey: key, categoryId: cat.id, sub: p.sub, model: p.model, name: p.name, price: 0, stock: 0, features: p.features, description: p.description ?? '', specs: p.specs ?? [], images: p.images ?? [], tag: '', hidden: true, reviews: 0, embedding: { create: { text: embeddingText(p, cats.get(p.cat)) } } },
    });
    await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'catalogue.draft.create', entity: 'Product', entityId: p.id, diff: { model: p.model, hidden: true, price: 0, photos: p.images?.length ?? 0 } } });
    created++;
  }
  console.log(`${key === 'mruk' ? 'Mr UK' : 'Skywood'} drafts: ${created} created (hidden, no price), ${skipped} skipped, ${newCats} categor${newCats === 1 ? 'y' : 'ies'} and ${subs} sub-categor${subs === 1 ? 'y' : 'ies'} added.`);
}

/**
 * One-time import of the client's official 2026 retail price list (packages/db/data/retail-prices-2026.json, RETAIL column only).
 * Runs when Setting "priceFeed.version" differs from the file's version, then stores the version, so a re-run does nothing
 * and later price edits in the admin are never overwritten. Products not in the feed are untouched. For each feed row:
 * sets Product.price; fills empty features and description from the spec text; publishes a draft (price 0, hidden) that now
 * has a price (see the second pass). One audit entry per changed product (actor "system:price-feed").
 */
const PRICE_FEED_KEY = 'priceFeed.version';
const STARTING_STOCK = 10;
interface PriceFeed { version: string; rows: { brandKey: string; productId: string; model: string; retailPrice: number; specs: string }[] }
function loadPriceFeed(): PriceFeed {
  return JSON.parse(readFileSync(resolve(here, '../data/retail-prices-2026.json'), 'utf8')) as PriceFeed;
}
/** First four items of a spec sentence, used as features only when a product has none. */
function featuresFromSpecs(text: string): string[] {
  return text.replace(/\.$/, '').split(/[;,]\s+/).map((x) => x.trim()).filter(Boolean).slice(0, 4).map((x) => x.charAt(0).toUpperCase() + x.slice(1));
}
async function syncPriceFeed() {
  const feed = loadPriceFeed();
  const done = await prisma.setting.findUnique({ where: { key: PRICE_FEED_KEY } });
  if ((done?.value as { version?: string } | null)?.version === feed.version) {
    console.log(`Price feed ${feed.version} already applied.`);
    return;
  }
  let changed = 0, same = 0, missing = 0, unhidden = 0, restocked = 0, needsPrice = 0, noPhoto = 0, filled = 0;
  const cats = new Map((await prisma.category.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  // A database that already took an earlier feed version only gets the publish/stock pass for products still at stock 0 or hidden,
  // so prices and stock staff changed since are never overwritten.
  const earlier = !!(done?.value as { version?: string } | null)?.version;
  for (const row of earlier ? [] : feed.rows) {
    const p = await prisma.product.findUnique({ where: { id: row.productId } });
    if (!p || p.brandKey !== row.brandKey) { missing++; continue; }
    const data: { price?: number; hidden?: boolean; features?: string[]; description?: string } = {};
    if (p.price !== row.retailPrice) data.price = row.retailPrice;
    if (!p.features.length && row.specs) data.features = featuresFromSpecs(row.specs);
    if (!p.description.trim() && row.specs) data.description = row.specs;
    if (!Object.keys(data).length) { same++; continue; }
    await prisma.product.update({ where: { id: p.id }, data });
    if (data.features || data.description) {
      filled++;
      const specs = (p.specs as { label: string; value: string }[] | null) ?? [];
      await prisma.productEmbedding.upsert({
        where: { productId: p.id },
        create: { productId: p.id, text: embeddingText({ model: p.model, name: p.name, sub: p.sub, features: data.features ?? p.features, description: data.description ?? p.description, specs } as RawProduct, cats.get(p.categoryId)) },
        update: { text: embeddingText({ model: p.model, name: p.name, sub: p.sub, features: data.features ?? p.features, description: data.description ?? p.description, specs } as RawProduct, cats.get(p.categoryId)) },
      });
    }
    await prisma.auditLog.create({
      data: {
        actor: 'system:price-feed', action: 'catalogue.price-feed', entity: 'Product', entityId: p.id,
        diff: { version: feed.version, price: { from: p.price, to: row.retailPrice }, ...(data.features || data.description ? { specsFilled: true } : {}) },
      },
    });
    changed++;
  }
  // Client decision: every product that has a price is published with stock 10 (once; later staff edits win). Products with
  // no price stay hidden (the store would show TZS 0) and are counted as "needs price"; products without a photo are published too.
  for (const p of await prisma.product.findMany({ where: { brandKey: { in: ['mruk', 'skywood'] } } })) {
    if (p.price <= 0) { if (p.hidden || p.stock === 0) needsPrice++; continue; }
    if (earlier ? p.stock > 0 && !p.hidden : p.stock === STARTING_STOCK && !p.hidden) continue;
    await prisma.product.update({ where: { id: p.id }, data: { stock: STARTING_STOCK, hidden: false } });
    await prisma.auditLog.create({
      data: { actor: 'system:price-feed', action: 'catalogue.price-feed.publish', entity: 'Product', entityId: p.id, diff: { version: feed.version, stock: { from: p.stock, to: STARTING_STOCK }, hidden: { from: p.hidden, to: false } } },
    });
    restocked++;
    if (p.hidden) unhidden++;
    if (!p.images.length) noPhoto++;
  }
  const summary = { version: feed.version, at: new Date().toISOString(), changed, restocked, unhidden, needsPrice, noPhoto };
  await prisma.setting.upsert({ where: { key: PRICE_FEED_KEY }, create: { key: PRICE_FEED_KEY, value: summary }, update: { value: summary } });
  console.log(`Price feed ${feed.version}: ${changed} price/spec update(s) (${filled} with specs filled), ${same} already current, ${missing} not found; ${restocked} product(s) set to stock ${STARTING_STOCK} and published (${unhidden} were hidden, ${noPhoto} without a photo); ${needsPrice} left hidden without a price.`);
}

/**
 * One-time import of short product descriptions (packages/db/data/product-descriptions-2026.json), written only from the client's
 * websites, the official 2026 price list and the catalogue. Runs when Setting "descriptionFeed.version" differs from the file's
 * version. Fills Product.description ONLY when it is empty or still the generic default (the raw price-list spec text the price
 * feed stored); staff-edited copy is never overwritten. One audit entry per changed product (actor "system:description-feed").
 */
const DESC_FEED_KEY = 'descriptionFeed.version';
interface DescFeed { version: string; rows: { brandKey: string; productId: string; model: string; description: string; source: string }[] }
function loadDescFeed(): DescFeed {
  return JSON.parse(readFileSync(resolve(here, '../data/product-descriptions-2026.json'), 'utf8')) as DescFeed;
}
async function syncDescriptionFeed() {
  const feed = loadDescFeed();
  const done = await prisma.setting.findUnique({ where: { key: DESC_FEED_KEY } });
  if ((done?.value as { version?: string } | null)?.version === feed.version) {
    console.log(`Description feed ${feed.version} already applied.`);
    return;
  }
  const generic = new Map(loadPriceFeed().rows.map((r) => [r.productId, r.specs.trim()]));
  const cats = new Map((await prisma.category.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  let changed = 0, kept = 0, missing = 0;
  for (const row of feed.rows) {
    const p = await prisma.product.findUnique({ where: { id: row.productId } });
    if (!p || p.brandKey !== row.brandKey) { missing++; continue; }
    const cur = p.description.trim();
    if (cur && cur !== generic.get(p.id) && cur !== row.description) { kept++; continue; }
    if (cur === row.description) continue;
    await prisma.product.update({ where: { id: p.id }, data: { description: row.description } });
    const specs = (p.specs as { label: string; value: string }[] | null) ?? [];
    const text = embeddingText({ model: p.model, name: p.name, sub: p.sub, features: p.features, description: row.description, specs } as RawProduct, cats.get(p.categoryId));
    await prisma.productEmbedding.upsert({ where: { productId: p.id }, create: { productId: p.id, text }, update: { text } });
    await prisma.auditLog.create({
      data: { actor: 'system:description-feed', action: 'catalogue.description-feed', entity: 'Product', entityId: p.id, diff: { version: feed.version, source: row.source, description: { from: cur, to: row.description } } },
    });
    changed++;
  }
  const summary = { version: feed.version, at: new Date().toISOString(), changed, kept, missing };
  await prisma.setting.upsert({ where: { key: DESC_FEED_KEY }, create: { key: DESC_FEED_KEY, value: summary }, update: { value: summary } });
  console.log(`Description feed ${feed.version}: ${changed} description(s) set, ${kept} staff-edited kept, ${missing} not found.`);
}

/** Default social profiles on a live database: only when the brand has none yet (staff edits always win). */
/** JSON with sorted keys (Postgres jsonb does not keep key order). */
function canonical(v: unknown): string {
  const sort = (x: unknown): unknown => (Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort((x as Record<string, unknown>)[k])])) : x);
  return JSON.stringify(sort(v));
}

async function syncSocial(BT: ReturnType<typeof loadHandoff>) {
  // Blocks added after launch: created once with their defaults, never overwritten (staff edit them in Admin › CMS).
  for (const key of ['mruk', 'skywood'] as const) {
    for (const block of ['social', 'about'] as const) {
      const json = (BT.cms(key) as Record<string, unknown>)[block];
      if (!json) continue;
      const row = await prisma.cmsBlock.findFirst({ where: { brandKey: key, key: block }, select: { id: true, updatedBy: true, json: true } });
      if (row) {
        // A block staff never edited follows the defaults (e.g. awards now shown on both brands, leadership added).
        if (row.updatedBy === 'system' && canonical(row.json) !== canonical(json)) {
          await prisma.cmsBlock.update({ where: { id: row.id }, data: { json: json as object } });
          await prisma.auditLog.create({ data: { actor: 'system:deploy', action: `cms.${block}.default`, entity: 'CmsBlock', entityId: `${key}:${block}` } });
          console.log(`  ${key} ${block} block updated to the current defaults.`);
        }
        continue;
      }
      await prisma.cmsBlock.create({ data: { brandKey: key, key: block, json: json as object } });
      await prisma.auditLog.create({ data: { actor: 'system:deploy', action: `cms.${block}.default`, entity: 'CmsBlock', entityId: `${key}:${block}` } });
      console.log(`  ${key} ${block} block added.`);
    }
  }
}

/** Named dealers from brand-data.js on a live database: create the ones missing (matched by phone or name + city). Idempotent. */
async function syncDealers(BT: ReturnType<typeof loadHandoff>) {
  // Placeholder showroom numbers (+255 700 000 3xx) were never real: blank them (the store shows "coming soon"),
  // and drop the Dodoma placeholder now that real Dodoma dealers are listed. Staff-entered numbers are untouched.
  const blanked = await prisma.supplier.updateMany({ where: { phone: { startsWith: '+255 700 000 3' } }, data: { phone: '' } });
  const dodoma = await prisma.supplier.deleteMany({ where: { city: 'Dodoma', area: 'City Centre', name: '' } });
  if (blanked.count || dodoma.count) {
    await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'supplier.cleanup', entity: 'Supplier', entityId: 'placeholders', diff: { phonesBlanked: blanked.count, dodomaPlaceholderRemoved: dodoma.count } } });
  }
  let created = 0;
  for (const d of BT.SUPPLIERS.filter((x) => x.name)) {
    const exists = await prisma.supplier.findFirst({ where: { OR: [{ phone: d.phone }, { name: d.name, city: d.city }] }, select: { id: true } });
    if (exists) continue;
    const row = await prisma.supplier.create({ data: { ...d, name: d.name! } });
    await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'supplier.create', entity: 'Supplier', entityId: row.id, diff: { name: d.name, city: d.city } } });
    created++;
  }
  console.log(`Dealers: ${created} added.`);
}

/** `seed.ts --tokens`: refresh the brand design tokens, role permissions, drafts and brand photos (safe on a live database). */
async function syncTokens() {
  // Dar es Salaam regional showroom: exact map position supplied by the client (Google Maps pin).
  await prisma.supplier.updateMany({
    where: { city: 'Dar es Salaam', area: 'Kariakoo', NOT: { lat: -6.822768 } },
    data: { lat: -6.822768, lng: 39.272055, type: 'Regional showroom and service centre' },
  });
  const BT = loadHandoff();
  for (const key of ['mruk', 'skywood'] as const) await prisma.brand.updateMany({ where: { key }, data: { tokens: brandTokens(BT.BRANDS[key]!, key) } });
  console.log('Brand design tokens refreshed.');
  await syncRolePermissions();
  await syncDealers(BT);
  await syncSocial(BT);
  for (const key of ['mruk', 'skywood'] as const) {
    await syncBrandDrafts(BT, key);
    await syncBrandPhotos(BT, key);
  }
  // After drafts and photos, so a former draft has its photos when the price publishes it.
  await syncPriceFeed();
  await syncDescriptionFeed();
  await syncPriceOnRequest();
  await syncPriceUpdate();
  await syncDemoCleanup();
  await syncProdReset();
  await syncSeasonLaunch('mruk', 'seasonLaunch.version', 'new-year-2027');
  await syncSeasonLaunch('skywood', 'seasonLaunch.skywood', 'new-year-2027');
}

/**
 * One-time (versioned) publish of photographed products that still have no price: the store shows them with their photo and
 * description and a "price coming soon" label (no buying) until a price > 0 is set. Runs when Setting "priceOnRequest.version"
 * differs from this version, then stores it, so staff who hide such a product later are never overridden. Stock is left as is.
 */
const POR_KEY = 'priceOnRequest.version';
const POR_VERSION = '2026-12-price-on-request-1';
async function syncPriceOnRequest() {
  const done = await prisma.setting.findUnique({ where: { key: POR_KEY } });
  if ((done?.value as { version?: string } | null)?.version === POR_VERSION) {
    console.log(`Price-on-request ${POR_VERSION} already applied.`);
    return;
  }
  const rows = await prisma.product.findMany({ where: { hidden: true, price: { lte: 0 }, images: { isEmpty: false } }, select: { id: true, brandKey: true, images: true } });
  const counts: Record<string, number> = {};
  for (const p of rows) {
    if (!p.images.some((u) => u.trim() !== '')) continue;
    await prisma.product.update({ where: { id: p.id }, data: { hidden: false } });
    await prisma.auditLog.create({ data: { actor: 'system:price-on-request', action: 'catalogue.price-on-request.publish', entity: 'Product', entityId: p.id, diff: { version: POR_VERSION, hidden: { from: true, to: false }, photos: p.images.length } } });
    counts[p.brandKey] = (counts[p.brandKey] ?? 0) + 1;
  }
  const value = { version: POR_VERSION, at: new Date().toISOString(), visible: counts };
  await prisma.setting.upsert({ where: { key: POR_KEY }, update: { value }, create: { key: POR_KEY, value } });
  console.log(`Price-on-request ${POR_VERSION}: ${JSON.stringify(counts)} product(s) published with a photo and no price yet.`);
}

/**
 * One-time price update from the client's returned price-request sheet (data/retail-prices-2026-update-1.json, RETAIL only).
 * Sets the price on products that still have none (never overwrites a price staff entered), publishes them with stock 10 when
 * they have no stock, and hides the models the client marked discontinued or duplicate. Audited; runs once per version.
 */
const DEMO_FLASH: [string, string, number][] = [
    ['mruk', 'mruk-uk-f215-30-4dl-wd', 15],
    ['mruk', 'mruk-uk-g5500q', 10],
    ['mruk', 'mruk-uk-55-smart', 12],
    ['mruk', 'mruk-uk-90wm', 8],
    ['skywood', 'skywood-sky-50-5bi', 15],
    ['skywood', 'skywood-csdc-18k', 10],
    ['skywood', 'skywood-sky-em19a01', 12],
    ['skywood', 'skywood-q9', 8],
];
/**
 * One-time removal of demo offers and demo reviews from the live store (runs only on Vercel, where the shared
 * production database lives; local and e2e databases keep their demo data). The prototype seed created random star
 * ratings and review counts, four "Flash deal" discounts per brand, demo discount codes with made-up usage, and
 * "Bestseller"/"Popular" badges. None were approved by the client. Staff-created promotions and codes are untouched.
 */
const DEMO_CLEANUP_KEY = 'demoOffersCleanup.version';
const DEMO_CLEANUP_VERSION = 'demo-cleanup-1';
async function syncDemoCleanup() {
  if (!process.env.VERCEL) return;
  const done = await prisma.setting.findUnique({ where: { key: DEMO_CLEANUP_KEY } });
  if ((done?.value as { version?: string } | null)?.version === DEMO_CLEANUP_VERSION) {
    console.log(`Demo cleanup ${DEMO_CLEANUP_VERSION} already applied.`);
    return;
  }
  const flash = await prisma.promotion.updateMany({ where: { kind: 'flash', title: 'Flash deal', active: true, OR: DEMO_FLASH.map(([brandKey, productId, percent]) => ({ brandKey, productId, percent })) }, data: { active: false } });
  const codes = await prisma.discountCode.updateMany({ where: { code: { in: ['SALARY12', 'KITCHEN10', 'POWER15', 'KARIBU10'] }, active: true }, data: { active: false } });
  const reviews = await prisma.product.updateMany({ where: { reviews: { gt: 0 } }, data: { reviews: 0 } });
  const badges = await prisma.product.updateMany({ where: { tag: { in: ['Bestseller', 'Popular'] } }, data: { tag: '' } });
  const value = { version: DEMO_CLEANUP_VERSION, flashOff: flash.count, codesOff: codes.count, reviewsCleared: reviews.count, badgesCleared: badges.count, at: new Date().toISOString() };
  await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'catalogue.demo-cleanup', entity: 'Setting', entityId: DEMO_CLEANUP_KEY, diff: value } });
  await prisma.setting.upsert({ where: { key: DEMO_CLEANUP_KEY }, update: { value }, create: { key: DEMO_CLEANUP_KEY, value } });
  console.log(`Demo cleanup: ${JSON.stringify(value)}`);
}

/**
 * One-time wipe of the demo operational data the fresh seed loaded into the live database (runs only on Vercel;
 * local and e2e databases keep their demo data). Only rows carrying the seed's own markers are deleted, so real
 * orders, customers and tickets placed since the store went live survive:
 *   - orders: seed number range (MU-10420…10482, SW-20330…20391) AND "<region> — demo address" AND a seed customer
 *     phone, plus the two fixed docs orders MU-10482 / SW-20391 (Asha Said, MOCK-<number> payment);
 *     their items, events, payments, invoices, Pay Later loans, settlements, applications and contracts go with them;
 *   - tickets: TK-4100…4103 with the seed phone; customers: a seed phone with a "— demo address" (kept, minus the demo
 *     address, when they also have a non-demo order); subscribers: the seed list (brand + name + phone/email);
 *   - the seed's "Weekend generator offer" campaign, campaign sends to demo people, loyalty rows of demo orders and
 *     customers, carts of deleted customers, and staff tasks linked to any deleted order, ticket or campaign.
 * Catalogue, CMS, settings, promotions, staff, roles, suppliers and the audit log are never touched. Counters are
 * cleared (the app then starts at its own default) only when no surviving row uses that series. Logs counts only.
 */
const PROD_RESET_KEY = 'prodReset.version';
const PROD_RESET_VERSION = 'prod-reset-1';
const DEMO_ADDRESS = ' — demo address';
const DEMO_CAMPAIGN = { name: 'Weekend generator offer', message: 'Hi {name}, 15% off generators this weekend with code {code}.' };
const inRange = (n: string, prefix: string, lo: number, hi: number) => {
  const m = new RegExp(`^${prefix}-(\\d+)$`).exec(n);
  return !!m && Number(m[1]) >= lo && Number(m[1]) <= hi;
};
function isDemoOrder(o: { number: string; contactPhone: string; contactName: string; addressLine: string; payments: { reference: string }[] }): boolean {
  const phones = new Set<string>(CUSTOMERS.map((c) => c[1]));
  if ((o.number === 'MU-10482' || o.number === 'SW-20391') && o.contactName === 'Asha Said' && o.contactPhone === '+255777210554') return o.payments.some((p) => p.reference === `MOCK-${o.number}`);
  const ranged = inRange(o.number, 'MU', 10_420, 10_482) || inRange(o.number, 'SW', 20_330, 20_391);
  return ranged && phones.has(o.contactPhone) && o.addressLine.endsWith(DEMO_ADDRESS);
}
async function syncProdReset() {
  if (!process.env.VERCEL) return;
  const done = await prisma.setting.findUnique({ where: { key: PROD_RESET_KEY } });
  if ((done?.value as { version?: string } | null)?.version === PROD_RESET_VERSION) {
    console.log(`Production reset ${PROD_RESET_VERSION} already applied.`);
    return;
  }
  const phones = CUSTOMERS.map((c) => c[1] as string);
  const counts = await prisma.$transaction(
    async (tx) => {
      // Orders ------------------------------------------------------------------------------------
      const candidates = await tx.order.findMany({
        where: { OR: [{ number: { in: ['MU-10482', 'SW-20391'] } }, { contactPhone: { in: phones }, addressLine: { endsWith: DEMO_ADDRESS } }] },
        select: { id: true, number: true, contactPhone: true, contactName: true, addressLine: true, payments: { select: { reference: true } } },
      });
      const orders = candidates.filter(isDemoOrder);
      const orderIds = orders.map((o) => o.id);
      const numbers = orders.map((o) => o.number);
      const loans = await tx.advanceLoan.findMany({ where: { orderId: { in: orderIds } }, select: { id: true } });
      const apps = await tx.salaryAdvanceApplication.findMany({ where: { orderId: { in: orderIds } }, select: { id: true } });
      const c: Record<string, number> = {};
      c.settlements = (await tx.loanSettlement.deleteMany({ where: { advanceLoanId: { in: loans.map((l) => l.id) } } })).count;
      c.loans = (await tx.advanceLoan.deleteMany({ where: { id: { in: loans.map((l) => l.id) } } })).count;
      c.contracts = (await tx.contract.deleteMany({ where: { applicationId: { in: apps.map((a) => a.id) } } })).count;
      c.instalments = (await tx.instalmentSchedule.deleteMany({ where: { applicationId: { in: apps.map((a) => a.id) } } })).count;
      c.applications = (await tx.salaryAdvanceApplication.deleteMany({ where: { id: { in: apps.map((a) => a.id) } } })).count;
      c.invoices = (await tx.invoice.deleteMany({ where: { orderId: { in: orderIds } } })).count;
      c.payments = (await tx.payment.deleteMany({ where: { orderId: { in: orderIds } } })).count;
      c.orderEvents = (await tx.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } })).count;
      c.orderItems = (await tx.orderItem.deleteMany({ where: { orderId: { in: orderIds } } })).count;
      c.loyaltyOfOrders = (await tx.loyaltyLedger.deleteMany({ where: { orderId: { in: orderIds } } })).count;
      c.orders = (await tx.order.deleteMany({ where: { id: { in: orderIds } } })).count;

      // Tickets ------------------------------------------------------------------------------------
      const tickets = (await tx.ticket.findMany({ where: { number: { in: ['TK-4100', 'TK-4101', 'TK-4102', 'TK-4103'] } }, select: { id: true, number: true, phone: true, name: true } })).filter((t) =>
        DEMO_TICKETS.some(([, , name, phone]) => t.phone === phone && t.name === name),
      );
      const ticketIds = tickets.map((t) => t.id);
      c.ticketMessages = (await tx.ticketMessage.deleteMany({ where: { ticketId: { in: ticketIds } } })).count;
      c.tickets = (await tx.ticket.deleteMany({ where: { id: { in: ticketIds } } })).count;

      // Customers: a seed phone with the seed's demo address. Kept (without the demo address) if they have a real order.
      const demoCustomers = await tx.customer.findMany({ where: { phone: { in: phones }, addresses: { some: { line: { endsWith: DEMO_ADDRESS } } } }, select: { id: true, _count: { select: { orders: true } } } });
      const gone = demoCustomers.filter((x) => x._count.orders === 0).map((x) => x.id);
      c.customersKept = demoCustomers.length - gone.length;
      c.addresses = (await tx.address.deleteMany({ where: { customerId: { in: demoCustomers.map((x) => x.id) }, line: { endsWith: DEMO_ADDRESS } } })).count;

      // Marketing ---------------------------------------------------------------------------------
      const subs = (await tx.subscriber.findMany({ select: { id: true, brandKey: true, name: true, phone: true, email: true } })).filter((s) =>
        DEMO_SUBS.some(([b, name, phone, email]) => s.brandKey === b && s.name === name && (phone ? s.phone === phone : s.email === email)),
      );
      const subIds = subs.map((s) => s.id);
      const camps = await tx.campaign.findMany({ where: { name: DEMO_CAMPAIGN.name, message: DEMO_CAMPAIGN.message, promoCode: 'POWER15' }, select: { id: true } });
      const campIds = camps.map((x) => x.id);
      c.campaignSends = (await tx.campaignSend.deleteMany({ where: { OR: [{ campaignId: { in: campIds } }, { subscriberId: { in: subIds } }, { customerId: { in: gone } }] } })).count;
      c.campaigns = (await tx.campaign.deleteMany({ where: { id: { in: campIds } } })).count;
      c.subscribers = (await tx.subscriber.deleteMany({ where: { id: { in: subIds } } })).count;
      c.loyaltyOfCustomers = (await tx.loyaltyLedger.deleteMany({ where: { customerId: { in: gone } } })).count;
      c.carts = (await tx.cart.deleteMany({ where: { customerId: { in: gone } } })).count;
      c.sessions = (await tx.session.deleteMany({ where: { customerId: { in: gone } } })).count;
      c.customers = (await tx.customer.deleteMany({ where: { id: { in: gone } } })).count;

      // Staff tasks linked to anything deleted (open and done).
      c.staffTasks = (
        await tx.staffTask.deleteMany({ where: { OR: [{ entity: 'Order', entityId: { in: numbers } }, { entity: 'Ticket', entityId: { in: ticketIds } }, { entity: 'Campaign', entityId: { in: campIds } }] } })
      ).count;

      // Counters: cleared only when no surviving row uses the series (the app then starts at its own default).
      const cleared: string[] = [];
      const series: [string, () => Promise<number>][] = [
        ['order:mruk', () => tx.order.count({ where: { brandKey: 'mruk' } })],
        ['order:skywood', () => tx.order.count({ where: { brandKey: 'skywood' } })],
        ['invoice', () => tx.invoice.count()],
        ['ticket', () => tx.ticket.count()],
        ['contract', () => tx.salaryAdvanceApplication.count()],
      ];
      for (const [key, left] of series) {
        if ((await left()) > 0) continue;
        if ((await tx.counter.deleteMany({ where: { key } })).count) cleared.push(key);
      }
      return { ...c, countersCleared: cleared };
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
  const value = { version: PROD_RESET_VERSION, at: new Date().toISOString(), ...counts };
  await prisma.auditLog.create({ data: { actor: 'system:deploy', action: 'ops.prod-reset', entity: 'Setting', entityId: PROD_RESET_KEY, diff: value } });
  await prisma.setting.upsert({ where: { key: PROD_RESET_KEY }, update: { value }, create: { key: PROD_RESET_KEY, value } });
  console.log(`Production reset: ${JSON.stringify(value)}`);
}

/**
 * Launch: switch a brand to the New Year theme once, in place of Christmas (same Setting and format as Admin › Settings › Seasonal theme).
 * Runs one time only (one version Setting per brand), so staff can switch it off afterwards and it stays off.
 */
async function syncSeasonLaunch(brand: 'mruk' | 'skywood', launchKey: string, version: string) {
  const key = `season.${brand}`;
  if (!process.env.VERCEL) return;
  const done = await prisma.setting.findUnique({ where: { key: launchKey } });
  if ((done?.value as { version?: string } | null)?.version === version) {
    console.log(`Season launch ${brand} ${version} already applied.`);
    return;
  }
  const actor = 'system:season-launch';
  const at = new Date().toISOString();
  const season = { theme: 'newyear', updatedBy: actor, at };
  await prisma.setting.upsert({ where: { key }, update: { value: season }, create: { key, value: season } });
  await prisma.auditLog.create({ data: { actor, action: 'season.newyear.on', entity: 'Setting', entityId: key, diff: { theme: 'newyear', version } } });
  await prisma.setting.upsert({ where: { key: launchKey }, update: { value: { version, at } }, create: { key: launchKey, value: { version, at } } });
  console.log(`Season launch: ${brand} New Year theme switched on (staff can switch it off in Admin › Settings).`);
}

const PRICE_UPDATE_KEY = 'priceUpdate.version';
interface PriceUpdate { version: string; rows: { brandKey: string; productId: string; model: string; retailPrice: number }[]; hide: { brandKey: string; productId: string; model: string; reason: string }[] }
async function syncPriceUpdate() {
  const feed = JSON.parse(readFileSync(resolve(here, '../data/retail-prices-2026-update-1.json'), 'utf8')) as PriceUpdate;
  const done = await prisma.setting.findUnique({ where: { key: PRICE_UPDATE_KEY } });
  if ((done?.value as { version?: string } | null)?.version === feed.version) {
    console.log(`Price update ${feed.version} already applied.`);
    return;
  }
  let priced = 0, kept = 0, missing = 0, hidden = 0;
  for (const row of feed.rows) {
    const p = await prisma.product.findUnique({ where: { id: row.productId } });
    if (!p || p.brandKey !== row.brandKey) { missing++; continue; }
    // No text at all keeps a product off the store: give it one factual line from its own name and model (no invented specs).
    const brandName = row.brandKey === 'mruk' ? 'Mr UK' : 'Skywood';
    const noText = !p.description.trim() && !p.features.some((f) => f.trim());
    const description = `${p.name.replace(/\s*\((model )?to confirm\)|\s*\(new model, to confirm\)/gi, '')} from ${brandName} (${p.model}). Ask us on WhatsApp or visit a showroom for full specifications.`;
    if (p.price > 0) {
      kept++;
      if (noText) { await prisma.product.update({ where: { id: p.id }, data: { description } }); await prisma.auditLog.create({ data: { actor: 'system:price-update', action: 'catalogue.price-update.description', entity: 'Product', entityId: p.id, diff: { version: feed.version, description: { from: '', to: description } } } }); }
      continue;
    }
    const data = { price: row.retailPrice, hidden: false, ...(p.stock > 0 ? {} : { stock: 10 }), ...(noText ? { description } : {}) };
    await prisma.product.update({ where: { id: p.id }, data });
    await prisma.auditLog.create({ data: { actor: 'system:price-update', action: 'catalogue.price-update', entity: 'Product', entityId: p.id, diff: { version: feed.version, price: { from: p.price, to: row.retailPrice }, stock: { from: p.stock, to: data.stock ?? p.stock }, hidden: { from: p.hidden, to: false } } } });
    priced++;
  }
  for (const h of feed.hide) {
    const p = await prisma.product.findUnique({ where: { id: h.productId } });
    if (!p || p.brandKey !== h.brandKey || p.hidden) continue;
    await prisma.product.update({ where: { id: p.id }, data: { hidden: true } });
    await prisma.auditLog.create({ data: { actor: 'system:price-update', action: 'catalogue.price-update.hide', entity: 'Product', entityId: p.id, diff: { version: feed.version, reason: h.reason, hidden: { from: false, to: true } } } });
    hidden++;
  }
  const value = { version: feed.version, at: new Date().toISOString(), priced, kept, missing, hidden };
  await prisma.setting.upsert({ where: { key: PRICE_UPDATE_KEY }, update: { value }, create: { key: PRICE_UPDATE_KEY, value } });
  console.log(`Price update ${feed.version}: ${priced} priced and published, ${kept} already priced (kept), ${missing} not found, ${hidden} hidden (discontinued or duplicate).`);
}

async function main() {
  if (process.argv.includes('--tokens')) return syncTokens();
  const BT = loadHandoff();
  console.log('Clearing existing data…');
  await prisma.$transaction([
    prisma.staffTask.deleteMany(),
    prisma.campaignSend.deleteMany(),
    prisma.campaign.deleteMany(),
    prisma.subscriber.deleteMany(),
    prisma.loyaltyLedger.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.ticketMessage.deleteMany(),
    prisma.ticket.deleteMany(),
    prisma.loanSettlement.deleteMany(),
    prisma.advanceLoan.deleteMany(),
    prisma.contract.deleteMany(),
    prisma.instalmentSchedule.deleteMany(),
    prisma.salaryAdvanceApplication.deleteMany(),
    prisma.invoice.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.orderEvent.deleteMany(),
    prisma.orderItem.deleteMany(),
    prisma.order.deleteMany(),
    prisma.cartItem.deleteMany(),
    prisma.cart.deleteMany(),
    prisma.session.deleteMany(),
    prisma.otpCode.deleteMany(),
    prisma.address.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.productEmbedding.deleteMany(),
    prisma.product.deleteMany(),
    prisma.category.deleteMany(),
    prisma.cmsBlock.deleteMany(),
    prisma.promotion.deleteMany(),
    prisma.discountCode.deleteMany(),
    prisma.supplier.deleteMany(),
    prisma.staffUser.deleteMany(),
    prisma.role.deleteMany(),
    prisma.brand.deleteMany(),
    prisma.setting.deleteMany(),
    prisma.counter.deleteMany(),
  ]);

  // Brands, categories, products -------------------------------------------
  const products: RawProduct[] = [];
  for (const key of ['mruk', 'skywood'] as const) {
    const b = BT.BRANDS[key]!;
    await prisma.brand.create({
      data: {
        key,
        name: b.name!,
        legal: b.legal!,
        domain: b.domain!,
        tagline: b.tagline!,
        whatsapp: b.whatsapp!,
        supportEmail: b.supportEmail!,
        heroImg: b.heroImg ?? '',
        tokens: brandTokens(b, key),
      },
    });
    const cats = BT.CATS[key]!;
    for (const [i, c] of cats.entries()) {
      await prisma.category.create({ data: { id: `${key}-${c.id}`, brandKey: key, slug: c.id, name: c.name, short: c.short, img: c.img, subs: c.subs, sort: i } });
    }
    const list = BT.productsAll(key);
    const live = list.filter((p) => !p.draft && !p.fromDraft).length;
    for (const [i, p] of list.entries()) {
      products.push(p);
      const images = LOCAL_IMAGES[p.id] ? [LOCAL_IMAGES[p.id]!] : p.images?.length ? p.images : p.img ? [p.img] : [];
      if (p.draft) {
        // Drafts: hidden with no price or stock; no rnd() call so the demo data below stays the same.
        await prisma.product.create({
          data: { id: p.id, brandKey: key, categoryId: `${key}-${p.cat}`, sub: p.sub, model: p.model, name: p.name, price: 0, stock: 0, features: p.features, description: p.description ?? '', specs: p.specs ?? [], images, tag: '', hidden: !images.some((u) => u.trim() !== ''), reviews: 0, embedding: { create: { text: embeddingText(p, cats.find((c) => c.id === p.cat)?.name) } } },
        });
        continue;
      }
      if (p.fromDraft) {
        // Former drafts priced from the 2026 retail list: stock stays 0 until the client supplies it; no rnd() call (demo data unchanged).
        await prisma.product.create({
          data: { id: p.id, brandKey: key, categoryId: `${key}-${p.cat}`, sub: p.sub, model: p.model, name: p.name, price: p.price, stock: p.stock, features: p.features, description: p.description ?? '', specs: p.specs ?? [], images, tag: '', hidden: !!p.hidden, reviews: 0, embedding: { create: { text: embeddingText(p, cats.find((c) => c.id === p.cat)?.name) } } },
        });
        continue;
      }
      await prisma.product.create({
        data: {
          id: p.id,
          brandKey: key,
          categoryId: `${key}-${p.cat}`,
          sub: p.sub,
          model: p.model,
          name: p.name,
          price: p.price,
          stock: p.stock,
          features: p.features,
          description: p.description ?? '',
          images,
          tag: p.tag,
          rating: Math.round((4.5 + rnd() * 0.45) * 10) / 10,
          reviews: 20 + Math.floor(rnd() * 300),
          // Later items in the handoff list are "new this season" (prototype reverses the list).
          createdAt: new Date(Date.now() - (live - i) * 86_400_000),
          embedding: { create: { text: [p.model, p.name, p.sub, ...p.features].join(' | ') } },
        },
      });
    }
    // CMS blocks
    const cms = BT.cms(key);
    // Storefront copy calls the Azania product "Pay Later" (internal names stay "Salary Advance").
    cms.announcement = payLaterCopy(cms.announcement);
    cms.seo = payLaterCopy(cms.seo);
    // Optional hero fields used by the brand redesign, with safe defaults (admin may edit them).
    cms.hero = (cms.hero as Record<string, unknown>[]).map((h) => ({ cta: '', href: '', price: null, imgMobile: '', layout: 'product', theme: 'dark', align: 'left', focal: '50% 50%', ...h }));
    for (const k of ['announcement', 'hero', 'megaPromo', 'deals', 'seo'] as const) {
      await prisma.cmsBlock.create({ data: { brandKey: key, key: k, json: cms[k] as object } });
    }
    await prisma.cmsBlock.create({ data: { brandKey: key, key: 'hot', json: [] } });
    for (const k of ['social', 'about'] as const) {
      const json = (cms as Record<string, unknown>)[k];
      if (json) await prisma.cmsBlock.create({ data: { brandKey: key, key: k, json: json as object } });
    }
  }
  console.log(`  ${products.length} products in 2 brands`);

  for (const s of BT.SUPPLIERS) await prisma.supplier.create({ data: s });

  // Promotions: flash deals and discount codes ------------------------------
  const flashPicks = DEMO_FLASH;
  for (const [brandKey, productId, percent] of flashPicks) {
    await prisma.promotion.create({ data: { brandKey, kind: 'flash', productId, percent, title: 'Flash deal', active: true } });
  }
  const yearEnd = new Date(Date.UTC(new Date().getUTCFullYear(), 11, 31, 20, 59));
  await prisma.discountCode.createMany({
    data: [
      { code: 'SALARY12', percent: 0, brandKey: null, active: true, expiresAt: yearEnd, uses: 214 },
      { code: 'KITCHEN10', percent: 10, brandKey: 'skywood', active: true, expiresAt: yearEnd, minSubtotal: 200_000, uses: 96 },
      { code: 'POWER15', percent: 15, brandKey: 'mruk', active: true, expiresAt: yearEnd, minSubtotal: 500_000, uses: 58 },
      { code: 'WELCOME5', percent: 5, brandKey: null, active: false, uses: 412 },
      { code: 'KARIBU10', percent: 10, brandKey: null, active: true, expiresAt: yearEnd, uses: 0 },
    ],
  });

  // Staff, roles ------------------------------------------------------------
  for (const r of ROLE_DEFS) {
    await prisma.role.create({ data: { id: r.id, name: r.name, permissions: [...r.permissions] } });
  }
  const ROLE_NAMES = Object.fromEntries(ROLE_DEFS.map((r) => [r.id, r.name])) as Record<string, string>;
  const staffPassword = process.env.SEED_STAFF_PASSWORD || 'ChangeMe-2026!';
  const staff = [
    ['Bernard Salia', 'bernard@bermitechs.com', 'owner', ['*']],
    ['Amani Kweka', 'amani@mruk.co.tz', 'manager', ['*']],
    ['Halima Juma', 'halima@skywood.co.tz', 'catalogue', ['skywood']],
    ['Daudi Mrisho', 'daudi@mruk.co.tz', 'warehouse', ['mruk']],
    ['Zawadi Nnko', 'zawadi@mruk.co.tz', 'support', ['*']],
    ['Salma Hassan', 'finance@mruk.co.tz', 'finance', ['*']],
    ['Neema Mushi', 'marketing@mruk.co.tz', 'marketing', ['*']],
    ['Joseph Mtui', 'orders@mruk.co.tz', 'orderdesk', ['*']],
    ['Rehema Kimaro', 'it@mruk.co.tz', 'website', ['*']],
  ] as const;
  for (const [name, email, roleId, brands] of staff) {
    await prisma.staffUser.create({ data: { name, email, roleId, brands: [...brands], passwordHash: hashPassword(staffPassword) } });
  }

  // Customers and demo orders ------------------------------------------------
  const byId = new Map(products.map((p) => [p.id, p]));
  const visible = products.filter((p) => !p.hidden && p.price > 0 && p.stock > 0);
  const counters = { mruk: 10_420, skywood: 20_330, invoice: 1_400, contract: 88_090, ticket: 4_100 };
  const customers = [];
  for (const [name, phone, region] of CUSTOMERS) {
    customers.push(await prisma.customer.create({ data: { name, phone, locale: 'en', consentAt: new Date(), addresses: { create: { region, line: `${region} — demo address`, isDefault: true } } } }));
  }

  const methodsWeighted: PaymentMethod[] = ['salary_advance', 'salary_advance', 'salary_advance', 'salary_advance', 'salary_advance', 'azania_account', 'azania_account', 'card', 'card', 'pay_on_delivery'];
  const now = Date.now();
  let made = 0;
  for (let day = 29; day >= 0; day--) {
    const perDay = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < perDay; k++) {
      const ci = Math.floor(rnd() * CUSTOMERS.length);
      const [name, phone, region] = CUSTOMERS[ci]!;
      const brandKey = rnd() < 0.62 ? 'mruk' : 'skywood';
      const pool = visible.filter((p) => p.brand === brandKey);
      const items = [pick(pool)];
      if (rnd() < 0.2) items.push(pick(pool));
      let method = pick(methodsWeighted);
      if (method === 'pay_on_delivery' && region !== 'Dar es Salaam') method = 'card';
      const subtotal = items.reduce((a, p) => a + p.price, 0);
      const delivery = deliveryFee(region, subtotal);
      const total = subtotal + delivery;
      const createdAt = new Date(now - day * 86_400_000 - Math.floor(rnd() * 10) * 3_600_000);
      // Older orders are further along the pipeline.
      const progress: OrderStatus[] = day > 6 ? ['delivered'] : day > 3 ? ['delivered', 'out_for_delivery', 'packed'] : day > 1 ? ['approved', 'packed', 'out_for_delivery'] : ['approved', 'placed'];
      let status = pick(progress);
      // Pay Later (Azania Partner Advance): the loan is booked instantly; now and then Azania gives no answer.
      if (method === 'salary_advance' && status === 'placed') status = rnd() < 0.3 ? 'bank_review' : 'approved';
      if (rnd() < 0.04 && day > 2) status = method === 'salary_advance' ? 'rejected' : 'cancelled';
      if (method === 'salary_advance' && day > 2 && day < 8 && rnd() < 0.05) status = 'cancelled';
      const seq = brandKey === 'mruk' ? counters.mruk++ : counters.skywood++;
      const months = method === 'salary_advance' ? pick(ADVANCE_TERMS) : null;
      // Demo Azania limit: the loan covers up to it; the rest is cash on delivery.
      const loanAmount = method === 'salary_advance' ? Math.min(total, pick([500_000, 1_000_000, 2_000_000, 3_000_000])) : 0;
      const loanStatus = method !== 'salary_advance' ? null : status === 'bank_review' ? 'UNKNOWN' : status === 'rejected' ? 'FAILED' : status === 'cancelled' ? 'REVERSAL_DUE' : 'COMPLETED';
      const booked = loanStatus === 'COMPLETED' || loanStatus === 'REVERSAL_DUE';
      const channel = pick(['web', 'web', 'app']);
      const order = await prisma.order.create({
        data: {
          number: orderNumber(brandKey, seq),
          brandKey,
          customerId: customers[ci]!.id,
          contactName: name,
          contactPhone: phone,
          region,
          addressLine: `${region} — demo address`,
          channel,
          paymentMethod: method,
          status,
          subtotal,
          deliveryFee: delivery,
          total,
          months,
          branch: region,
          consentAt: createdAt,
          createdAt,
          items: { create: items.map((p) => ({ productId: p.id, name: p.name, model: p.model, price: p.price, qty: 1 })) },
          events: { create: [{ status: 'placed', note: 'Order placed', at: createdAt, actor: 'customer' }, ...(status !== 'placed' ? [{ status, note: 'Seeded status', at: new Date(createdAt.getTime() + 3_600_000), actor: 'system' }] : [])] },
          payments: {
            create:
              method === 'salary_advance'
                ? // Pay Later: the loan part is paid by Azania; the cash part is collected at delivery.
                  booked
                  ? [
                      { method, amount: loanAmount, status: status === 'cancelled' ? 'refunded' : 'captured', reference: `CBS${seq}`, createdAt },
                      ...(total > loanAmount ? [{ method: 'cash', amount: total - loanAmount, status: status === 'delivered' ? 'captured' : status === 'cancelled' ? 'failed' : 'pending', reference: status === 'delivered' ? 'CASH-ON-DELIVERY' : '', createdAt }] : []),
                    ]
                  : []
                : {
                    method,
                    amount: total,
                    status: method === 'pay_on_delivery' ? (status === 'delivered' ? 'captured' : 'pending') : status === 'placed' ? 'pending' : status === 'cancelled' ? 'refunded' : 'captured',
                    reference: `MOCK-${seq}`,
                    createdAt,
                  },
          },
        },
      });
      made++;
      if (!['placed', 'cancelled', 'bank_review', 'rejected'].includes(status)) {
        const cashOpen = method === 'pay_on_delivery' || (method === 'salary_advance' && total > loanAmount);
        await prisma.invoice.create({ data: { number: `INV-${createdAt.getUTCFullYear()}-${String(counters.invoice++).padStart(5, '0')}`, orderId: order.id, amount: total, status: status === 'delivered' || !cashOpen ? 'paid' : 'issued', issuedAt: createdAt } });
      }
      if (method === 'salary_advance' && months && loanStatus) {
        const account = `0210${String(100000000 + ci * 7919).slice(0, 9)}`;
        const completedAt = booked ? new Date(createdAt.getTime() + 60_000) : null;
        const interest = Math.round(loanAmount * 0.05 * months); // MOCK ONLY: same demo rate as the mock bank
        const dueBy = completedAt ? settlementDueBy(completedAt) : null;
        // Older loans are settled by Azania; a few stay unpaid past 24 h (overdue) for the demo.
        const settled = !!dueBy && dueBy.getTime() < now && rnd() > 0.08;
        await prisma.advanceLoan.create({
          data: {
            orderId: order.id,
            brandKey,
            idempotencyKey: `seed-${order.number}`,
            accountEnc: encrypt(account),
            accountLast4: account.slice(-4),
            amount: loanAmount,
            cashAmount: total - loanAmount,
            tenorMonths: months,
            status: loanStatus,
            loanId: booked ? `AZLN-${seq}` : null,
            cbsReference: booked ? `CBS${seq}` : null,
            loanInterest: booked ? interest : null,
            outstandingAmount: booked ? loanAmount + interest : null,
            failureReason: loanStatus === 'FAILED' ? 'Declined by Azania Bank (demo)' : '',
            signerName: name,
            requestedAt: createdAt,
            completedAt,
            reversalDueAt: loanStatus === 'REVERSAL_DUE' ? new Date(createdAt.getTime() + 20 * 3_600_000) : null,
            reversalNote: loanStatus === 'REVERSAL_DUE' ? 'Cancelled before dispatch: Azania loan reversal due (netted from the next settlement or refunded to Azania).' : '',
            createdAt,
            settlements: completedAt && dueBy
              ? {
                  create: [
                    { kind: 'LOAN', amount: loanAmount, dueBy, batchDate: settlementBatchDate(completedAt), status: settled ? 'SETTLED' : 'AWAITING', settledAt: settled ? new Date(dueBy.getTime() - 2 * 3_600_000) : null, bankTransferRef: settled ? `AZ-TRF-${settlementBatchDate(completedAt)}` : '', createdAt: completedAt },
                    ...(loanStatus === 'REVERSAL_DUE' ? [{ kind: 'REVERSAL', amount: -loanAmount, dueBy: settlementDueBy(new Date(createdAt.getTime() + 20 * 3_600_000)), batchDate: settlementBatchDate(new Date(createdAt.getTime() + 20 * 3_600_000)), status: 'AWAITING' }] : []),
                  ],
                }
              : undefined,
          },
        });
      }
    }
  }
  console.log(`  ${made} demo orders`);

  // Fixed demo orders used in docs and prototype copy (track MU-10482 / SW-20391).
  for (const [num, brandKey, pid, region, status] of [
    ['MU-10482', 'mruk', 'mruk-uk-g3500q', 'Zanzibar', 'out_for_delivery'],
    ['SW-20391', 'skywood', 'skywood-multi-purpose-blender-p5a', 'Dar es Salaam', 'out_for_delivery'],
  ] as const) {
    const p = byId.get(pid)!;
    const delivery = deliveryFee(region, p.price);
    await prisma.order.create({
      data: {
        number: num,
        brandKey,
        contactName: 'Asha Said',
        contactPhone: '+255777210554',
        region,
        channel: 'web',
        paymentMethod: 'azania_account',
        status,
        subtotal: p.price,
        deliveryFee: delivery,
        total: p.price + delivery,
        consentAt: new Date(),
        items: { create: { productId: p.id, name: p.name, model: p.model, price: p.price, qty: 1 } },
        events: { create: [{ status: 'placed', note: 'Order placed', actor: 'customer' }, { status: 'approved', note: 'Payment confirmed', actor: 'system' }, { status: 'packed', note: 'Packed at warehouse', actor: 'system' }, { status, note: 'Dispatched', actor: 'system' }] },
        payments: { create: { method: 'azania_account', amount: p.price + delivery, status: 'captured', reference: `MOCK-${num}` } },
      },
    });
  }

  // Tickets ---------------------------------------------------------------
  const tickets = DEMO_TICKETS;
  for (const [brandKey, issue, name, phone, productId, description, status] of tickets) {
    await prisma.ticket.create({ data: { number: `TK-${counters.ticket++}`, brandKey, issue, name, phone, productId, description, status, messages: { create: { author: name, body: description } } } });
  }

  // Marketing: demo subscribers and loyalty points for delivered orders --------------
  const subs = DEMO_SUBS;
  const custByPhone = new Map(customers.map((c) => [c.phone, c.id]));
  for (const [brandKey, name, phone, email, source, daysAgo, active] of subs) {
    const at = new Date(Date.now() - daysAgo * 86_400_000);
    await prisma.subscriber.create({
      data: { brandKey, name, phone: phone || null, email: email || null, smsOptIn: !!phone && active, emailOptIn: !!email && active, consentAt: at, source, createdAt: at, unsubscribedAt: active ? null : new Date(at.getTime() + 5 * 86_400_000), customerId: (phone && custByPhone.get(phone)) || null },
    });
  }
  const delivered = await prisma.order.findMany({ where: { status: 'delivered', customerId: { not: null } }, select: { id: true, number: true, brandKey: true, total: true, customerId: true, createdAt: true } });
  await prisma.loyaltyLedger.createMany({
    data: delivered
      .filter((o) => pointsForOrder(o.total) > 0)
      .map((o) => ({ customerId: o.customerId!, brandKey: o.brandKey, points: pointsForOrder(o.total), reason: 'order', orderId: o.id, key: `order:${o.id}:earn`, note: `Order ${o.number} delivered`, at: new Date(o.createdAt.getTime() + 2 * 86_400_000) })),
  });
  console.log(`  ${subs.length} subscribers, loyalty points on ${delivered.length} delivered orders`);

  await seedTasks();

  // Counters and settings ------------------------------------------------------
  await prisma.counter.createMany({
    data: [
      { key: 'order:mruk', value: Math.max(counters.mruk, 10_483) },
      { key: 'order:skywood', value: Math.max(counters.skywood, 20_392) },
      { key: 'invoice', value: counters.invoice },
      { key: 'contract', value: counters.contract },
      { key: 'ticket', value: counters.ticket },
    ],
  });
  await prisma.setting.createMany({
    data: [
      { key: 'notifications', value: { orders: true, bank: true, stock: true, tickets: true, daily: false } },
      { key: 'security', value: { sessionTimeoutMinutes: 30, require2fa: true, backups: 'daily' } },
      { key: 'regions', value: REGIONS.map((r) => ({ ...r })) },
      // Pay Later by Azania Bank starts OFF for both brands (agreement with the bank still being negotiated).
      // Owners/managers switch it on in Admin › Settings; e2e tests that need it switch it on first.
      // The fresh catalogue already carries the retail price list, so the one-time deploy import has nothing to do.
      { key: PRICE_FEED_KEY, value: { version: loadPriceFeed().version, at: new Date().toISOString(), by: 'seed' } },
      // brand-data.js already carries the descriptions, so the one-time deploy import has nothing to do.
      { key: POR_KEY, value: { version: POR_VERSION, at: new Date().toISOString(), by: 'seed' } },
      { key: DESC_FEED_KEY, value: { version: loadDescFeed().version, at: new Date().toISOString(), by: 'seed' } },
      { key: 'payLater.mruk', value: { enabled: false, updatedBy: 'seed', at: new Date().toISOString() } },
      { key: 'payLater.skywood', value: { enabled: false, updatedBy: 'seed', at: new Date().toISOString() } },
      // Seasonal storefront theme (Admin › Settings › Seasonal theme) starts OFF.
      { key: 'season.mruk', value: { theme: null, updatedBy: 'seed', at: new Date().toISOString() } },
      { key: 'season.skywood', value: { theme: null, updatedBy: 'seed', at: new Date().toISOString() } },
    ],
  });

  console.log('\nSeed complete.');
  console.log(`Staff logins (password: ${process.env.SEED_STAFF_PASSWORD ? '$SEED_STAFF_PASSWORD' : staffPassword}):`);
  for (const [name, email, roleId] of staff) console.log(`  ${email.padEnd(26)} ${ROLE_NAMES[roleId]} (${name})`);
  console.log('Two-factor authentication is enrolled on first sign-in.');
}

/**
 * Demo work queues: the tasks each team would have been routed for the seeded orders, tickets,
 * stock and campaigns (same rules as the live site, packages/core/src/tasks.ts), plus a few done ones.
 */
async function seedTasks() {
  const H = 3_600_000;
  const now = Date.now();
  const staff = await prisma.staffUser.findMany({ select: { id: true, roleId: true, email: true, name: true } });
  const byEmail = new Map(staff.map((s) => [s.email, s]));
  // Demo opt-in: the warehouse lead gets task notifications by SMS (mock adapter, nothing is really sent).
  await prisma.staffUser.update({ where: { email: 'daudi@mruk.co.tz' }, data: { phone: '+255754100200', notifyVia: ['sms'] } });

  const rows: { spec: TaskSpec; at: Date; assigneeId?: string | null }[] = [];
  const add = (e: TaskEvent, at: Date, assigneeId?: string | null) => {
    for (const spec of routeEvent(e).open) rows.push({ spec, at, assigneeId });
  };

  const orders = await prisma.order.findMany({ where: { status: { in: ['approved', 'packed', 'bank_review', 'rejected', 'cancelled'] } }, include: { advanceLoan: true }, orderBy: { createdAt: 'asc' } });
  for (const o of orders) {
    const at = new Date(o.createdAt.getTime() + H);
    const l = o.advanceLoan;
    if (o.status === 'approved' && l) add({ type: 'loan.completed', brand: o.brandKey, number: o.number, cash: l.cashAmount }, at);
    else if (o.status === 'approved') add({ type: 'order.paid', brand: o.brandKey, number: o.number, method: o.paymentMethod as 'card' }, at);
    else if (o.status === 'packed') add({ type: 'order.status', brand: o.brandKey, number: o.number, from: 'approved', to: 'packed' }, at);
    else if (o.status === 'bank_review' && l) add({ type: 'loan.unknown', brand: o.brandKey, number: o.number, account: `•••• ${l.accountLast4}` }, o.createdAt);
    else if (o.status === 'cancelled') {
      add({ type: 'order.status', brand: o.brandKey, number: o.number, from: 'approved', to: 'cancelled' }, new Date(now - 20 * H));
      if (l?.status === 'REVERSAL_DUE') add({ type: 'loan.reversal', brand: o.brandKey, number: o.number, account: `•••• ${l.accountLast4}`, amount: l.amount }, new Date(now - 20 * H));
    }
  }
  // Settlements Azania has not paid within 24 hours.
  const late = await prisma.loanSettlement.findMany({ where: { kind: 'LOAN', status: 'AWAITING', dueBy: { lt: new Date(now) } }, include: { loan: { include: { order: { select: { number: true } } } } } });
  for (const r of late) {
    await prisma.loanSettlement.update({ where: { id: r.id }, data: { status: 'OVERDUE' } });
    add({ type: 'settlement.overdue', brand: r.loan.brandKey, number: r.loan.order.number, loanId: r.loan.loanId ?? '', amount: r.amount }, r.dueBy);
  }

  // Tickets: one new ticket past the 2-hour reply SLA, one open ticket untouched for 30 hours (escalated).
  const support = staff.find((s) => s.roleId === 'support');
  const tickets = await prisma.ticket.findMany({ where: { status: { not: 'resolved' } }, orderBy: { number: 'asc' } });
  for (const [i, t] of tickets.entries()) {
    const created = new Date(now - (t.status === 'new' ? (i === 0 ? 3 : 1) : 30) * H);
    await prisma.ticket.update({ where: { id: t.id }, data: { createdAt: created, updatedAt: created, assignee: support?.name ?? '' } });
    add({ type: 'ticket.created', brand: t.brandKey, ticketId: t.id, number: t.number, issue: t.issue }, created, support?.id);
    const hours = (now - created.getTime()) / H;
    for (const spec of routeEvent({ type: 'ticket.stale', brand: t.brandKey, ticketId: t.id, number: t.number, status: t.status, hours }).open) {
      const same = rows.find((r) => r.spec.key === spec.key);
      if (same) same.spec = { ...same.spec, ...spec };
      else rows.push({ spec, at: new Date(now - 6 * H) });
    }
  }

  // Stock and photos.
  for (const p of await prisma.product.findMany({ where: { stock: { lte: 6 }, price: { gt: 0 } } })) add({ type: 'stock.level', brand: p.brandKey, productId: p.id, model: p.model, stock: p.stock, hidden: p.hidden }, new Date(now - 26 * H));
  for (const b of ['mruk', 'skywood']) add({ type: 'catalogue.photos', brand: b, missing: await prisma.product.count({ where: { brandKey: b, hidden: false, images: { isEmpty: true } } }) }, new Date(now - 48 * H));

  // Marketing: a sent campaign with a few failures goes back to the manager to review.
  const owner = byEmail.get('amani@mruk.co.tz');
  const sentAt = new Date(now - 4 * H);
  const camp = await prisma.campaign.create({
    data: { brandKey: 'mruk', name: 'Weekend generator offer', channel: 'sms', audience: { type: 'subscribers', filters: {} }, message: 'Hi {name}, 15% off generators this weekend with code {code}.', promoCode: 'POWER15', status: 'sent', sentAt, stats: { targeted: 6, sent: 5, failed: 1, optedOut: 1 }, createdBy: owner?.email ?? 'system', createdAt: new Date(sentAt.getTime() - H) },
  });
  add({ type: 'campaign.result', brand: 'mruk', campaignId: camp.id, name: camp.name, ok: true, sent: 5, failed: 1 }, sentAt);

  for (const { spec, at, assigneeId } of rows) {
    await prisma.staffTask.create({
      data: {
        kind: spec.kind,
        category: spec.category,
        title: spec.title,
        detail: spec.detail,
        roleId: spec.role,
        assigneeId: assigneeId ?? null,
        brandKey: spec.brand,
        entity: spec.entity,
        entityId: spec.entityId,
        href: spec.href,
        priority: spec.priority,
        dueAt: spec.dueMinutes === null ? null : new Date(at.getTime() + spec.dueMinutes * 60_000),
        key: spec.key,
        createdAt: at,
      },
    });
  }

  // A little history: recent pack tasks finished by the warehouse.
  const daudi = byEmail.get('daudi@mruk.co.tz');
  const done = await prisma.order.findMany({ where: { status: { in: ['out_for_delivery', 'delivered'] }, brandKey: 'mruk' }, orderBy: { createdAt: 'desc' }, take: 4 });
  for (const o of done) {
    const spec = routeEvent({ type: 'order.paid', brand: o.brandKey, number: o.number, method: 'card' }).open[0]!;
    const t = await prisma.staffTask.create({
      data: { kind: spec.kind, category: spec.category, title: spec.title, detail: spec.detail, roleId: spec.role, brandKey: spec.brand, entity: spec.entity, entityId: spec.entityId, href: spec.href, priority: spec.priority, key: `${spec.key}~seed`, status: 'done', doneAt: new Date(o.createdAt.getTime() + 3 * H), doneBy: daudi?.name ?? 'Warehouse', createdAt: new Date(o.createdAt.getTime() + H), assigneeId: daudi?.id ?? null },
    });
    await prisma.staffTask.update({ where: { id: t.id }, data: { key: `${spec.key}~${t.id}` } });
  }
  console.log(`  ${rows.length} open staff tasks routed to teams`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

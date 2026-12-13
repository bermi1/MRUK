import type { Metadata } from 'next';
import Link from 'next/link';
import { ProductCard } from '@/components/store/brands/ProductCard';
import { BuyBox } from '@/components/store/BuyBox';
import { Gallery } from '@/components/store/Gallery';
import { productLifestyle } from '@/lib/product-media';
import { HeaderOffset } from '@/components/store/HeaderOffset';
import { ArrowRightIcon, ChatIcon, ChevronLeftIcon, PinIcon, Stars } from '@/components/icons';
import { Highlights } from '@/components/store/pdp/Highlights';
import { ProductDetails, type DetailSection } from '@/components/store/pdp/ProductDetails';
import { StickyBuyBar } from '@/components/store/pdp/StickyBuyBar';
import { fmt, stockState, waLink } from '@/lib/format';
import type { BrandKey } from '@/lib/types';
import { getCart, getCompareIds } from '@/server/cart';
import { getBrand, getFlashDeals, getProduct, getProducts, getSuppliers } from '@/server/catalog';
import { getT } from '@/server/locale';
import { JsonLd, OgProduct } from '@/components/seo/JsonLd';
import { productLabel, publicUrl } from '@/lib/site';
import { breadcrumbLd, graph, pageMeta, productDescription, productLd, productTitle } from '@/server/seo';
import { payLaterOn } from '@/server/paylater';
import { CompareSimilar } from '@/components/store/pdp/CompareSimilar';
import { PriceSoon } from '@/components/store/PriceSoon';
import { isPriced } from '@/lib/priced';
import { cleanSpecs, deliveryFee, featureFacts, FREE_DELIVERY_THRESHOLD, highlights, REGIONS, MAX_ADVANCE_TERM } from '@bt/core';

/** Server-side title, description, canonical and OG/Twitter card (image, model, name, price in TZS). */
export async function generateMetadata({ params }: { params: Promise<{ brand: string; id: string }> }): Promise<Metadata> {
  const { brand: key, id } = (await params) as { brand: BrandKey; id: string };
  const [brand, base, flash, payLater] = await Promise.all([getBrand(key), getProduct(key, id), getFlashDeals(key), payLaterOn(key)]);
  const deal = flash.find((f) => f.id === base.id);
  const p = deal ? { ...base, price: deal.dealPrice } : base;
  return pageMeta({
    brand,
    path: `/p/${p.id}`,
    title: productTitle(p, brand.name),
    description: productDescription(p, brand.name, payLater),
    images: p.images.slice(0, 4).map((src) => ({ url: src, alt: productLabel(p) })),
    ogType: 'product',
  });
}

/** Staff descriptions are plain text; blank lines (or single line breaks) separate paragraphs. */
const paragraphs = (text: string | undefined) =>
  (text ?? '')
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean);

export default async function ProductPage({ params }: { params: Promise<{ brand: string; id: string }> }) {
  const { brand: key, id } = (await params) as { brand: BrandKey; id: string };
  const [brand, p, products, cmp, cart, suppliers, t, payLater, flash] = await Promise.all([getBrand(key), getProduct(key, id), getProducts(key), getCompareIds(key), getCart(key), getSuppliers(key), getT(), payLaterOn(key), getFlashDeals(key)]);
  // getProducts already applies live deals (p.price = what the customer pays); the deal gives its end date.
  const deal = flash.find((f) => f.id === p.id);
  const priced = isPriced(p);
  const st = stockState(p.stock);
  const stockText = st === 'out' ? t('outOfStock') : st === 'low' ? t('onlyLeft', { n: p.stock }) : t('inStock', { n: p.stock });
  const jsonLd = graph(
    productLd(brand, p, deal ? { price: deal.dealPrice, endsAt: deal.dealEndsAt } : null),
    breadcrumbLd(brand, [
      { name: p.catName, path: `/c/${p.cat}` },
      { name: productLabel(p), path: `/p/${p.id}` },
    ]),
  );

  const url = publicUrl(key, `/p/${p.id}`);
  const features = p.features.map((f) => f.trim()).filter(Boolean);
  const desc = paragraphs(p.description);
  const specs = cleanSpecs(p.specs);
  const wa = brand.whatsapp ? waLink(brand.whatsapp, `Hello ${brand.name}, I have a question about ${p.name} (${p.model}): ${url}`) : '';
  const waBtn = wa ? (
    <a className="pdx-wa" href={wa} target="_blank" rel="noopener noreferrer">
      <ChatIcon size={18} /> {t('chatWhatsApp')}
    </a>
  ) : null;
  const featureList = (
    <ul className="pdx-bullets">
      {features.map((f) => (
        <li key={f}>{f}</li>
      ))}
    </ul>
  );

  // Spec table: model, brand, category and type, then what staff entered; without staff specs,
  // only the measurable facts the features themselves state (nothing invented).
  const factLabel = { capacity: t('specCapacity'), power: t('specPower'), cooling: t('specCooling'), size: t('specSize') } as const;
  const specRows: { label: string; value: string }[] = [
    { label: t('specModel'), value: p.model },
    { label: t('specBrand'), value: brand.name },
    { label: t('specCategory'), value: p.catName },
    ...(p.sub && p.sub.toLowerCase() !== p.catName.toLowerCase() ? [{ label: t('specType'), value: p.sub }] : []),
    ...(specs.length ? specs : featureFacts(features).map((f) => ({ label: factLabel[f.kind], value: f.value }))),
  ];

  const sections: DetailSection[] = [];
  if (desc.length || features.length)
    sections.push({
      id: 'overview',
      title: t('pdOverview'),
      content: desc.length ? (
        <div className="pdx-prose" data-testid="pdp-overview">
          {desc.map((d, k) => (
            <p key={k}>{d}</p>
          ))}
        </div>
      ) : (
        // No description yet: the features become the overview (and the Key features section is skipped).
        <div className="pdx-prose" data-testid="pdp-overview">
          <p>{t('pdOverviewLead', { name: p.name, model: p.model })}</p>
          {featureList}
        </div>
      ),
    });
  if (desc.length && features.length) sections.push({ id: 'features', title: t('pdFeatures'), content: featureList });
  sections.push({
    id: 'specs',
    title: t('pdSpecs'),
    content: (
      <table className="pdx-specs" data-testid="pdp-specs">
        <caption className="sr-only">{t('pdSpecs')}</caption>
        <tbody>
          {specRows.map((r, k) => (
            <tr key={`${r.label}-${k}`}>
              <th scope="row">{r.label}</th>
              <td>{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ),
  });
  sections.push({
    id: 'delivery',
    title: t('pdDelivery'),
    content: (
      <div className="pdx-prose">
        <table className="pdx-specs pdx-fees" data-testid="pdp-fees">
          <thead>
            <tr>
              <th scope="col">{t('pdRegion')}</th>
              <th scope="col">{t('pdFee')}</th>
              <th scope="col">{t('pdEta')}</th>
            </tr>
          </thead>
          <tbody>
            {REGIONS.map((r) => {
              const fee = deliveryFee(r.name, p.price);
              return (
                <tr key={r.name}>
                  <th scope="row">{r.name}</th>
                  <td>{fee === 0 ? <b className="pdx-free">{t('pdFree')}</b> : fmt(fee)}</td>
                  <td>{r.eta === 'tomorrow' ? t('pdEtaNext') : t('pdEtaDays')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="pdx-note">
          {t('pdFreeDar', { amount: fmt(FREE_DELIVERY_THRESHOLD) })} {t('pdFeeNote')}
        </p>
        {suppliers.length > 0 && (
          <p>
            {t('pdPickup')}{' '}
            <Link href={`/${key}/suppliers`} className="pdx-link">
              <PinIcon size={15} /> {t('pdShowrooms', { n: suppliers.length })}
            </Link>
          </p>
        )}
        <p>{t('pdReturns')}</p>
        {waBtn}
      </div>
    ),
  });
  sections.push({
    id: 'warranty',
    title: t('pdWarranty'),
    content: (
      <div className="pdx-prose">
        <p>{t('pdWarrantyAsk')}</p>
        {waBtn}
        <ul className="pdx-links">
          <li>
            <Link href={`/${key}/support`} className="pdx-link">
              {t('pdSupportForm')} <ArrowRightIcon size={15} />
            </Link>
          </li>
          {brand.supportEmail && (
            <li>
              <a href={`mailto:${brand.supportEmail}`} className="pdx-link">
                {t('pdEmail', { email: brand.supportEmail })}
              </a>
            </li>
          )}
          {suppliers.length > 0 && (
            <li>
              <Link href={`/${key}/suppliers`} className="pdx-link">
                {t('pdShowrooms', { n: suppliers.length })} <ArrowRightIcon size={15} />
              </Link>
            </li>
          )}
        </ul>
      </div>
    ),
  });
  if (payLater && priced)
    sections.push({
      id: 'pay-later',
      title: t('pdPayLater'),
      content: (
        <div className="pdx-prose">
          <p>{t('pdPlLead')}</p>
          <p className="monthly" style={{ fontWeight: 600 }}>
            {t('pdPlFrom', { amount: fmt(p.price / MAX_ADVANCE_TERM) })}
          </p>
          <Link href={`/${key}/pay-later`} className="pdx-link">
            {t('pdPlLink')} <ArrowRightIcon size={15} />
          </Link>
        </div>
      ),
    });

  const galleryLabels = {
    prev: t('pdPrev'),
    next: t('pdNext'),
    photo: t('pdPhoto', { n: '{n}' }),
    thumbs: t('pdPhotos', { name: productLabel(p) }),
    video: t('pdVideo'),
    lifestyle: t('pdInHome'),
    zoom: t('pdZoom'),
    close: t('pdClose'),
  };
  // Only this product's own media: its photos, its video when staff added one, and photos of this exact model in a home.
  const media = { video: p.video ? { src: p.video, poster: p.images[0] ?? '' } : null, lifestyle: productLifestyle(p.id) };
  // Models to compare: the same kind of item only (same category and sub-type, e.g. inverter AC vs inverter AC),
  // live with a photo (getProducts already drops hidden ones), up to 3, closest in price. None: no section.
  const kind = (x: { sub: string }) => x.sub.trim().toLowerCase();
  const similar = products
    .filter((x) => priced && x.id !== p.id && x.cat === p.cat && kind(p) !== '' && kind(x) === kind(p) && x.img)
    .sort((a, b) => Math.abs(a.price - p.price) - Math.abs(b.price - p.price))
    .slice(0, 3);
  // Skywood: a quiet rail of other pieces in the same category (photos only, max 8).
  const more = key === 'skywood' ? products.filter((x) => x.id !== p.id && x.cat === p.cat && x.img).slice(0, 8) : [];

  return (
    <div className="wrap pdp-page" style={{ paddingTop: 24 }}>
      <JsonLd data={jsonLd} />
      <OgProduct price={p.price} availability={p.stock > 0 ? 'in stock' : 'out of stock'} brand={brand.name} />
      <HeaderOffset />
      {/* Desktop: full trail. Phones: one 44px "back to category" link (a long trail wraps and adds nothing). */}
      <nav aria-label="Breadcrumb" className="pdp-crumbs">
        <ol>
          <li className="pdp-crumb-home">
            <Link href={`/${key}`}>{t('home')}</Link>
          </li>
          <li>
            <Link href={`/${key}/c/${p.cat}`}>
              <ChevronLeftIcon size={16} className="pdp-crumb-back" />
              {p.catName}
            </Link>
          </li>
          <li className="pdp-crumb-here" aria-current="page">
            {p.model}
          </li>
        </ol>
      </nav>
      <div className="pdp">
        <Gallery images={p.images} name={p.name} model={p.model} sub={p.sub} badge="" labels={galleryLabels} video={media.video} lifestyle={media.lifestyle} />
        <div className="pdp-info">
          <div className="eyebrow-muted" style={{ fontSize: 12 }}>
            {p.model}
          </div>
          <h1 style={{ margin: '8px 0 0', fontSize: 'clamp(26px, 2.8vw, 38px)', lineHeight: 1.1, fontWeight: 500, letterSpacing: '-.02em' }}>{p.name}</h1>
          {/* Stars only when there are real reviews behind them (same rule as the product card). */}
          {p.reviews > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#B7791F', fontWeight: 600, marginTop: 10 }}>
              <Stars value={p.rating} size={15} /> <span style={{ color: 'var(--muted)', fontWeight: 500 }}>{p.rating.toFixed(1)} · {p.reviews} reviews</span>
            </div>
          )}
          {priced ? (
            <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginTop: 18, flexWrap: 'wrap' }}>
            <span data-testid="pdp-price" style={{ fontSize: 'clamp(26px, 3vw, 34px)', fontWeight: 600, letterSpacing: '-.02em' }}>{fmt(p.price)}</span>
            {p.off > 0 && (
              <>
                <s data-testid="pdp-was" style={{ fontSize: 16, color: 'var(--muted)' }}>{fmt(p.listPrice)}</s>
                <span className="badge" style={{ background: '#E23B3B', color: '#fff' }}>
                  {t('flashDealOff', { n: p.off })}
                </span>
              </>
            )}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('vatNote')}</div>
          <div className={`pdp-stock is-${st}`} data-testid="stock-status" data-stock={st} role="status">
            <i aria-hidden="true" />
            {stockText}
          </div>
            </>
          ) : null}
          <Highlights items={highlights(features, 4)} label={t('pdHighlights')} />
          {priced ? (
            <>
          <BuyBox
            brand={key}
            product={{ id: p.id, name: p.name, model: p.model, price: p.price, stock: p.stock, img: p.img, features: p.features }}
            share={{ url, domain: brand.domain, brandName: brand.name }}
            inCompare={cmp.includes(p.id)}
            initialMonths={cart.months}
            payLater={payLater}
            labels={{ payInFull: t('payInFull'), payInFullSub: payLater ? t('payInFullSub') : t('payInFullSubCard'), salaryAdvance: payLater ? t('salaryAdvance') : '', salaryAdvanceSub: payLater ? t('salaryAdvanceSub') : '', addToCart: t('addToCart'), buyNow: t('buyNow'), buyWithAdvance: payLater ? t('buyWithAdvance') : '', share: t('share'), outOfStock: t('outOfStock') }}
          />
            </>
          ) : (
            <PriceSoon whatsapp={brand.whatsapp} brandName={brand.name} p={p} variant="pdp" />
          )}
          <div id="pdp-buy-sentinel" aria-hidden="true" />
          <div className="perks">
            <a href="#delivery">
              <b>{t('perkDelivery')}</b>
              {t('perkDeliveryV')}
            </a>
            <Link href={`/${key}/suppliers`}>
              <b>{t('perkPickup')}</b>
              {t('perkPickupV', { n: suppliers.length })}
            </Link>
            <a href="#warranty">
              <b>{t('perkSupport')}</b>
              {t('perkSupportV')}
            </a>
          </div>
        </div>
      </div>
      <CompareSimilar brand={key} current={p} others={similar} t={{ title: t('pdCompare'), sub: t('pdCompareSub'), price: t('pdCmpPrice'), rating: t('pdCmpRating'), key: t('pdCmpKey'), view: t('viewProduct'), thisOne: t('pdCmpThis'), pick: t('pdCmpPick'), pickLabel: t('pdCmpPickLabel'), aiNote: t('pdCmpAiNote') }} />
      <ProductDetails title={t('pdDetails')} sections={sections} />
      {more.length > 0 && (
        <section className="pdp-more" aria-labelledby="pdp-more-h">
          <div className="pdp-more-head">
            <h2 id="pdp-more-h">{t('pdMoreIn', { cat: p.catName })}</h2>
            <Link href={`/${key}/c/${p.cat}`} className="pdx-link">
              {t('seeAll')} <ArrowRightIcon size={15} />
            </Link>
          </div>
          <div className="pdp-more-track">
            {more.map((x) => (
              <ProductCard key={x.id} p={x} brand="skywood" perMonth="" />
            ))}
          </div>
        </section>
      )}
      {priced && p.stock > 0 && (
      <StickyBuyBar
        brand={key}
        id={p.id}
        name={p.name}
        model={p.model}
        image={p.img}
        price={fmt(p.price)}
        monthly={payLater ? t('orPerMonth', { amount: fmt(p.price / MAX_ADVANCE_TERM) }) : ''}
        stock={p.stock}
        labels={{ addToCart: t('addToCart'), outOfStock: t('outOfStock') }}
      />
      )}
    </div>
  );
}

import Link from 'next/link';
import type { BrandView, CategoryView, ProductView } from '@/lib/types';
import type { MessageKey } from '@/lib/i18n';
import { reviewsFor } from '@/lib/content';
import { fmt, waLink } from '@/lib/format';
import type { BundleView, FlashDeal } from '@/server/catalog';
import { AddBundleButton } from '../../CartButtons';
import { subscribeLabels } from '../../Footer';
import { Subscribe } from '../../Subscribe';
import { PImg } from '../../PImg';
import { SafeImg } from '../../SafeImg';
import { MRUK_RAIL_SIZES, ProductCard } from '../ProductCard';
import { Rail } from '../Rail';
import type { HeroLabels, HeroSlideView } from '../shared';
import { ArrowRightIcon, CardIcon, ChatIcon, PinIcon, ShieldIcon, Stars, TruckIcon } from '../../../icons';
import { MRUK_FILM, MRUK_XMAS_FILM } from './FilmHero';
import { FilmsHero } from './FilmsHero';
import { FilmTile } from './FilmTile';
import { Spotlight } from './Spotlight';
import { GiftGuide, HeroDecor, pickGifts } from '../GiftGuide';
import { ShowcaseTabs } from './ShowcaseTabs';
import { productLabel } from '@/lib/site';
import { hasPhoto } from '@/lib/photo';

type T = (k: MessageKey, v?: Record<string, string | number>) => string;

/** Photos from the Mr UK kitchen shoot, each used once. One face only (the hob photo); the pair are hands-only shots of the gas hob in use (the one kitchen product listed). */
const LIFE = {
  story: '/img/lifestyle/mruk-kitchen-hob.webp',
  detail: '/img/lifestyle/mruk-kitchen-hob-detail.webp',
};

function Head({ kicker, title, action }: { kicker?: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="mv7-head" data-reveal>
      <div>
        {kicker && <p className="mv7-kicker">{kicker}</p>}
        <h2 className="mv7-h2">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function More({ href, children, light }: { href: string; children: React.ReactNode; light?: boolean }) {
  return (
    <Link href={href} className={`mv7-link ${light ? 'light' : ''}`}>
      {children} <ArrowRightIcon size={16} className="i-arrow" />
    </Link>
  );
}

/**
 * Mr UK home (v7). Ten sections, one shopper question each, in this order:
 *  1 film hero + trust line   — "is this a real brand for homes like mine?"
 *  2 shop by category         — "where is my aisle?"
 *  3 spotlight (CMS slides)   — "what are you proud of right now?"
 *  4 best sellers / new       — "what do people like me buy?"
 *  5 kitchen story            — "how does it look in a real home?"
 *  6 deals and bundles        — "what is cheaper today?"
 *  7 see it working (films)   — "what does it look like in a real home?"
 *  8 Pay Later                — "can I afford it?"
 *  9 reviews                  — "can I trust you?"
 * 10 showrooms + subscribe    — "where can I see it, and how do I hear about offers?"
 * Light surfaces throughout; navy only for the film hero and Pay Later. Every image appears once.
 * Products without a photo, and single-item "bundles", are never merchandised.
 */
export function MrukHome(props: {
  brand: BrandView;
  slides: HeroSlideView[];
  heroLabels: HeroLabels;
  cats: CategoryView[];
  products: ProductView[];
  flash: FlashDeal[];
  bundles: BundleView[];
  supplierCount: number;
  cities: string[];
  compare: string[];
  focus: ProductView | undefined;
  /** Seasonal offer (Admin › CMS): when on, it leads the offer banner. */
  offer?: { on: boolean; eyebrow: string; title: string; sub: string; cta: string; href: string; img: string };
  /** Admin switch: false removes the Pay Later section, trust item and every monthly price. */
  payLater: boolean;
  t: T;
  /** New Year theme on: the closing-year countdown, shown in place of the film hero. */
  closing?: React.ReactNode;
  /** Christmas theme on (Admin › Settings): seasonal hero eyebrow. */
  season?: boolean;
}) {
  const { brand, slides, heroLabels, cats, products, flash, bundles, supplierCount, cities, compare, focus, payLater, t, offer, season, closing } = props;
  const b = `/${brand.key}`;
  const perMonth = payLater ? t('perMonthShort') : '';
  // Only products whose photo loads, in stock first (an out-of-stock item never leads a row).
  const shown = products.filter((p) => hasPhoto(p.img));
  const inStockFirst = <P extends ProductView>(list: P[]) => [...list].sort((x, y) => Number(y.stock > 0) - Number(x.stock > 0));
  const deals = inStockFirst(flash.filter((p) => hasPhoto(p.img)));
  const sets = bundles.filter((d) => d.items.length >= 2 && d.items.every((p) => hasPhoto(p.img) && p.stock > 0));
  const reviews = reviewsFor('mruk', payLater);
  const avg = products.length ? products.reduce((a, p) => a + p.rating, 0) / products.length : 0;
  const reviewCount = products.reduce((a, p) => a + p.reviews, 0);
  const kitchen = cats.find((c) => c.id === 'kitchen');
  const tvCat = cats.find((c) => c.id === 'music-tv');
  const fridgeCat = cats.find((c) => c.id === 'fridges');
  // One film only: the second film repeated the same person and the same shots.
  const film = season ? MRUK_XMAS_FILM : MRUK_FILM;
  const films = [{ ...film, label: t('mxFilm1') }];
  const spot: HeroSlideView[] = slides.length
    ? slides.filter((s) => hasPhoto(s.img))
    : focus && hasPhoto(focus.img)
      ? [{ ...SPOT_BASE, eyebrow: focus.catName, title: productLabel(focus), img: focus.img, href: `${b}/p/${focus.id}`, price: focus.price, model: focus.model, name: focus.name, features: focus.features, pid: focus.stock > 0 ? focus.id : '', showPrice: true }]
      : [];
  // Every photo appears once on the page. Featured slots claim theirs in page order; rows then skip claimed photos.
  const used = new Set<string>(spot.map((s) => s.img));
  const claim = (src: string | undefined) => {
    if (src) used.add(src);
    return src;
  };
  // Offer banner: the deepest in-stock deal.
  const topDeal = inStockFirst([...deals].sort((a, c) => c.off - a.off)).find((d) => d.stock > 0 && !used.has(d.img));
  claim(topDeal?.img);
  // With no single-product deal running, the banner shows the bundle that saves the most.
  const offerImg = offer?.on ? offer.img : '';
  const offerSet = topDeal ? undefined : [...sets].sort((x, y) => y.save - x.save)[0];
  const byPopular = (list: ProductView[]) => [...list].sort((x, y) => y.reviews - x.reviews || y.rating - x.rating);
  // Hero key product: popular, in stock, with a photo not used elsewhere.
  const keyProd = closing ? undefined : byPopular(shown).find((p) => p.stock > 0 && !used.has(p.img));
  claim(keyProd?.img);
  const gifts = season ? pickGifts(cats, shown, used) : [];
  gifts.forEach((g) => claim(g.product.img));
  // Category tiles: each its own photo (a second angle where the catalogue has one).
  const catPics = new Map<string, string>();
  for (const c of cats) {
    const ps = shown.filter((p) => p.cat === c.id);
    const pool = [...ps.flatMap((p) => p.images.slice(1).filter(hasPhoto)), ...ps.map((p) => p.img), c.img].filter((s): s is string => hasPhoto(s));
    const pic = pool.find((s) => !used.has(s)) ?? '';
    catPics.set(c.id, claim(pic) ?? '');
  }
  const catMeta = (c: CategoryView) => {
    const ps = products.filter((p) => p.cat === c.id);
    return { from: ps.length ? Math.min(...ps.map((p) => p.price)) : 0, pic: catPics.get(c.id) ?? '' };
  };
  const free = <P extends ProductView>(list: P[]) => list.filter((p) => !used.has(p.img));
  const kitchenPicks = free(shown.filter((p) => p.cat === 'kitchen')).slice(0, 3);
  kitchenPicks.forEach((p) => claim(p.img));
  const best = free(byPopular(shown).filter((p) => p.stock > 0)).slice(0, 10);
  const newest = free(inStockFirst([...shown].sort((x, y) => y.createdAt.localeCompare(x.createdAt)))).filter((p) => !best.some((x) => x.id === p.id)).slice(0, 10);
  const railDeals = free(deals).filter((p) => !best.some((x) => x.id === p.id));
  const rail = (list: ProductView[]) => (
    <Rail labels={{ prev: t('prev'), next: t('next') }} className="mu-rail mv7-rail">
      {list.map((p) => (
        <ProductCard key={p.id} p={p} inCompare={compare.includes(p.id)} brand="mruk" badge={p.tag || undefined} perMonth={perMonth} sizes={MRUK_RAIL_SIZES} />
      ))}
    </Rail>
  );
  const wa = brand.whatsapp ? waLink(brand.whatsapp, `Hello ${brand.name}, I would like to visit a showroom.`) : '';

  return (
    <div className="mu-home mv7">
      {season && <HeroDecor />}
      {/* 1 · Film hero */}
      {closing || <FilmsHero
        films={films}
        eyebrow={season ? t('filmEyebrowXmas') : t('filmEyebrow')}
        title={t('filmTitle')}
        sub={t('filmSub')}
        primary={{ href: `${b}/shop`, label: t('filmShop') }}
        secondary={{ href: `${b}/deals`, label: t('mv7Deals') }}
        labels={{ pause: t('mv7PauseVideo'), play: t('pdPlay') }}
        sound={season ? { on: t('filmSoundOn'), off: t('filmSoundOff') } : undefined}
        feature={keyProd ? { href: `${b}/p/${keyProd.id}`, name: keyProd.name, model: keyProd.model, sub: keyProd.sub, img: keyProd.img, price: fmt(keyProd.price), kicker: t('mv7KeyProd') } : undefined}
      />}
      {/* Trust line: the four promises in one calm row, each linking to the detail */}
      <nav className="mv7-trust" aria-label={t('helpAndServices')}>
        <div className="wrap mv7-trust-in nsb">
          {(
            [
              [<TruckIcon key="1" size={18} strokeWidth={1.4} />, t('trustDelivery'), `${b}/track`],
              [<ShieldIcon key="2" size={18} strokeWidth={1.4} />, t('trustWarranty'), `${b}/support`],
              payLater ? ([<CardIcon key="3" size={18} strokeWidth={1.4} />, t('trustAdvance'), `${b}/pay-later`] as const) : ([<ChatIcon key="3" size={18} strokeWidth={1.4} />, t('trustSupport'), `${b}/support#whatsapp`] as const),
              [<PinIcon key="4" size={18} strokeWidth={1.4} />, t('trustShowrooms', { n: supplierCount }), `${b}/suppliers`],
            ] as const
          ).map(([icon, label, href]) => (
            <Link key={href} href={href} className="mv7-trust-item">
              {icon}
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </nav>

      {season && <GiftGuide brand="mruk" gifts={gifts} products={shown} t={t} />}

      {/* 2 · Shop by category */}
      <section className="wrap mv7-sec">
        <Head title={t('shopByCategory')} action={<More href={`${b}/shop`}>{t('viewAll')}</More>} />
        <div className="mv7-cats nsb" data-reveal>
          {cats.map((c) => {
            const m = catMeta(c);
            return (
              <Link key={c.id} href={`${b}/c/${c.id}`} className="mv7-cat">
                <span className="mv7-cat-art" aria-hidden="true">
                  {m.pic && <SafeImg src={m.pic} alt="" />}
                </span>
                <span className="mv7-cat-name">{c.name}</span>
                {m.from > 0 && <span className="mv7-cat-from">{t('fromPrice', { amount: fmt(m.from) })}</span>}
              </Link>
            );
          })}
        </div>
      </section>

      {/* Offer banner: the deepest live deal, else the best bundle, one tap to the deals page. Never an empty picture space. */}
      {(offer?.on || topDeal) && (
        <section className="wrap mv7-sec">
          <Link href={offer?.on ? offer.href : `${b}/deals`} className={`mv7-offer ${offerImg || topDeal || offerSet ? '' : 'is-text'}`} data-reveal data-testid="offer-banner">
            <span className="mv7-offer-copy">
              <span className="mv7-kicker light">{offer?.on ? offer.eyebrow || t('mv7Deals') : t('mv7Deals')}</span>
              <span className="mv7-offer-t">{offer?.on ? offer.title : t('mv7OfferT', { n: topDeal!.off, name: topDeal!.name })}</span>
              {offer?.on && offer.sub && <span className="mv7-offer-s">{offer.sub}</span>}
              {topDeal && (
                <span className="mv7-offer-p">
                  {offer?.on && <small>{topDeal.name} · </small>}
                  {fmt(topDeal.dealPrice)} <s>{fmt(topDeal.price)}</s>
                </span>
              )}
              {offerSet && (
                <span className="mv7-offer-p">
                  <small>
                    {offerSet.title}: {offerSet.items.map((p) => p.name).join(' + ')}
                  </small>
                  <br />
                  {fmt(offerSet.now)} <s>{fmt(offerSet.was)}</s>
                </span>
              )}
              <span className="mv7-offer-cta">
                {offer?.on ? offer.cta : t('seeDeals')} <ArrowRightIcon size={16} className="i-arrow" />
              </span>
            </span>
            {offerImg ? (
              <span className="mv7-offer-img" aria-hidden="true">
                <img src={offerImg} alt="" loading="lazy" decoding="async" />
              </span>
            ) : topDeal ? (
              <span className="mv7-offer-img" aria-hidden="true">
                <PImg src={topDeal.img} alt="" model={topDeal.model} sub={topDeal.sub} size="md" />
              </span>
            ) : offerSet ? (
              <span className="mv7-offer-img is-set">
                {offerSet.items.slice(0, 2).map((p) => (
                  <span key={p.id} aria-hidden="true">
                    <PImg src={p.img} alt="" model={p.model} sub={p.sub} size="md" />
                  </span>
                ))}
                <span className="mv7-save">{t('saveN', { n: offerSet.save })}</span>
              </span>
            ) : null}
          </Link>
        </section>
      )}

      {/* 7 · See it working: product films, playing only while on screen */}
      {(tvCat || fridgeCat) && (
        <section className="mv7-blue mv7-films-band">
          <div className="wrap">
          <Head kicker={t('actionKicker')} title={t('actionTitle')} />
          <div className="mv7-films mv7-films-3" data-reveal>
            {fridgeCat && (
              <Link href={`${b}/c/${fridgeCat.id}`} className="mv7-film">
                <FilmTile src="/video/mruk-fridge.mp4" poster="/video/mruk-fridge.webp" />
                <span className="mv7-h3">{t('needColdWater')}</span>
                <span className="mv7-link">
                  {fridgeCat.name} <ArrowRightIcon size={16} className="i-arrow" />
                </span>
              </Link>
            )}
            {tvCat && (
              <Link href={`${b}/c/${tvCat.id}`} className="mv7-film">
                <FilmTile src="/video/mruk-tv.mp4" poster="/video/mruk-tv.webp" />
                <span className="mv7-h3">{t('needMusicTv')}</span>
                <span className="mv7-link">
                  {tvCat.name} <ArrowRightIcon size={16} className="i-arrow" />
                </span>
              </Link>
            )}
            {/* Client photo (Mr UK shoot): a still beside the two films; shirt logos cropped out. */}
            <Link href={`${b}/shop`} className="mv7-film mv7-film-tall">
              <span className="mv7-film-media">
                <img src="/img/lifestyle/mruk-home-ac.webp" alt="" loading="lazy" decoding="async" width={1365} height={1400} />
              </span>
              <span className="mv7-h3">{t('homeComfort')}</span>
              <span className="mv7-link">
                {t('viewAll')} <ArrowRightIcon size={16} className="i-arrow" />
              </span>
            </Link>
          </div>
          </div>
        </section>
      )}

      {/* 3 · Spotlight: Admin › CMS slides */}
      {spot.length > 0 && (
        <section className="wrap mv7-sec mv7-spot">
          <Spotlight slides={spot} labels={heroLabels} kicker={slides.length ? t('spotlight') : t('inFocus')} nav={{ prev: t('prev'), next: t('next') }} />
        </section>
      )}

      {/* 4 · Best sellers / new arrivals */}
      {best.length > 0 && (
        <section className="wrap mv7-sec">
          <Head title={t('mxShowcaseTitle')} action={<More href={`${b}/shop`}>{t('viewAll')}</More>} />
          <ShowcaseTabs
            label={t('mxShowcase')}
            tabs={[
              { id: 'best', label: t('mxBest'), panel: rail(best) },
              ...(newest.length ? [{ id: 'new', label: t('newArrivals'), panel: rail(newest) }] : []),
            ]}
          />
        </section>
      )}

      {/* 5 · Kitchen story: products in a real Tanzanian kitchen */}
      <section className="wrap mv7-sec">
        <div className="mv7-story" data-reveal>
          {/* One person once: her photo leads, a product-only detail sits as an inset (no second photo of the same model). */}
          <div className="mv7-story-media">
            <img className="mv7-story-main" src={LIFE.story} alt="" loading="lazy" decoding="async" width={1600} height={1200} />
            <img className="mv7-story-inset" src={LIFE.detail} alt="" loading="lazy" decoding="async" width={900} height={900} />
          </div>
          <div className="mv7-story-copy">
            <p className="mv7-kicker">{t('mxLifeKicker')}</p>
            <h2 className="mv7-h2">{t('mxLifeTitle')}</h2>
            <p className="mv7-body">{t('mxLifeSub')}</p>
            {kitchenPicks.length > 0 && (
              <ul className="mv7-picks">
                {kitchenPicks.map((p) => (
                  <li key={p.id}>
                    <Link href={`${b}/p/${p.id}`}>
                      <span className="mv7-pick-img">
                        <PImg src={p.img} alt="" model={p.model} sub={p.sub} size="xs" />
                      </span>
                      <span className="mv7-pick-t">
                        {p.name}
                        <b>{fmt(p.price)}</b>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <More href={kitchen ? `${b}/c/${kitchen.id}` : `${b}/shop`}>{t('mxLifeCta')}</More>
          </div>
        </div>
      </section>

      {/* 6 · Deals and bundles (light band) */}
      {(railDeals.length > 0 || sets.length > 0) && (
        <section className="mv7-deals">
          <div className="wrap">
            <Head
              kicker={t('mv7Deals')}
              title={t('mv7DealsTitle')}
            />
            <ShowcaseTabs
              label={t('mv7Deals')}
              tabs={[
                ...(railDeals.length
                  ? [
                      {
                        id: 'deals',
                        label: t('flashDeals'),
                        panel: (
                          <Rail labels={{ prev: t('prev'), next: t('next') }} className="mu-rail mv7-rail">
                            {railDeals.map((p) => (
                              <ProductCard key={p.id} p={p} inCompare={compare.includes(p.id)} brand="mruk" price={p.dealPrice} was={p.price} badge={`−${p.off}%`} perMonth={perMonth} sizes={MRUK_RAIL_SIZES} />
                            ))}
                          </Rail>
                        ),
                      },
                    ]
                  : []),
                ...(sets.length
                  ? [
                      {
                        id: 'sets',
                        label: t('bundlesTitle'),
                        panel: (
                          <div className="mv7-sets nsb" style={{ ['--n' as string]: Math.min(3, sets.length) }}>
                            {sets.map((d) => (
                              <article key={d.title} className="mv7-set">
                                <div className="mv7-set-art">
                                  {d.items.slice(0, 3).map((p) => (
                                    <span key={p.id}>
                                      <PImg src={p.img} alt={productLabel(p)} model={p.model} sub={p.sub} size="sm" />
                                    </span>
                                  ))}
                                  <span className="mv7-save">{t('saveN', { n: d.save })}</span>
                                </div>
                                <h3 className="mv7-h3">{d.title}</h3>
                                <p className="mv7-small">{d.items.map((p) => p.name).join(' + ')}</p>
                                <div className="mv7-set-foot">
                                  <p className="mv7-price">
                                    {fmt(d.now)} <s>{fmt(d.was)}</s>
                                  </p>
                                  <AddBundleButton brand="mruk" ids={d.items.map((p) => p.id)} className="mv7-btn" />
                                </div>
                              </article>
                            ))}
                          </div>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        </section>
      )}

      {/* 8 · Pay Later (blue band) */}
      {payLater && (
        <section className="mv7-pl">
          <div className="wrap mv7-pl-in">
            <div>
              <img src="/brand/azania-bank.png" alt="Azania Bank" width={56} height={44} loading="lazy" className="mv7-az" />
              <h2 className="mv7-h2 light">{t('advanceTitle')}</h2>
              <More href={`${b}/pay-later`} light>
                {t('payLaterHow')}
              </More>
            </div>
            <ol className="mv7-steps">
              {(
                [
                  ['advanceStep1', 'advanceStep1Sub'],
                  ['advanceStep2', 'advanceStep2Sub'],
                  ['advanceStep3', 'advanceStep3Sub'],
                ] as const
              ).map(([a, d], n) => (
                <li key={a}>
                  <span className="mv7-step-n">{n + 1}</span>
                  <b>{t(a)}</b>
                  <span>{t(d)}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {/* 9 · Reviews */}
      {reviews.length > 0 && (
        <section className="wrap mv7-sec">
          <Head
            kicker={t('reviewsTitle')}
            title={reviewCount > 0 ? t('swRated', { r: avg.toFixed(1), n: reviewCount.toLocaleString('en-US') }) : t('reviewsTitle')}
            action={reviewCount > 0 ? <Stars value={avg} size={18} className="mv7-stars" label={t('ratedOutOf', { r: avg.toFixed(1) })} /> : undefined}
          />
          <div className="mv7-reviews nsb" data-reveal>
            {reviews.slice(0, 3).map((r) => (
              <figure key={r.name} className="mv7-review">
                <Stars value={5} size={14} className="mv7-stars" />
                <blockquote>{r.q}</blockquote>
                <figcaption>
                  <b>{r.name}</b> · {r.city} · {r.product}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* 10 · Showrooms (no stock photo we do not have: a calm panel with the real towns) + subscribe */}
      <section className="wrap mv7-sec mv7-last">
        <div className="mv7-visit" data-reveal>
          <div>
            <p className="mv7-kicker">{t('visitUs')}</p>
            <h2 className="mv7-h2">{t('mv7Visit', { n: supplierCount, m: cities.length })}</h2>
            <div className="mv7-row">
              <Link href={`${b}/suppliers`} className="mv7-btn">
                <PinIcon size={16} /> {t('findNearest')}
              </Link>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="mv7-btn ghost">
                  <ChatIcon size={16} /> {t('chatWhatsApp')}
                </a>
              )}
            </div>
          </div>
          <ul className="mv7-towns" aria-label={t('visitUs')}>
            {cities.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
        <div className="mv7-sub">
          <Subscribe brand="mruk" source="home" labels={subscribeLabels(t, brand.name)} className="home-sub" />
        </div>
      </section>
    </div>
  );
}

const SPOT_BASE: HeroSlideView = {
  eyebrow: '',
  title: '',
  sub: '',
  img: '',
  href: '',
  price: 0,
  model: '',
  name: '',
  kind: '',
  features: [],
  cta: '',
  pid: '',
  layout: 'product',
  imgMobile: '',
  theme: 'dark',
  align: 'left',
  focal: '50% 50%',
  showPrice: true,
  video: '',
  videoPoster: '',
  audio: '',
};

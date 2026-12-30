import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { AppBar, TabBar } from '@/components/store/AppChrome';
import { Footer, subscribeLabels } from '@/components/store/Footer';
import { SubscribePopup } from '@/components/store/SubscribePopup';
import { CookieConsent } from '@/components/store/CookieConsent';
import { MrukHeader } from '@/components/store/brands/mruk/Header';
import { MrukMobileMenu } from '@/components/store/brands/mruk/MobileMenu';
import type { HeaderProps, MegaProduct, MobileMenuProps } from '@/components/store/brands/shared';
import { SkywoodHeader } from '@/components/store/brands/skywood/Header';
import { SkywoodMobileMenu } from '@/components/store/brands/skywood/MobileMenu';
import { RevealObserver } from '@/components/store/Reveal';
import { archivo, fraunces } from '@/fonts/brand';
import '@/styles/pdp.css';
import QRCode from 'qrcode';
import { ContactFab } from '@/components/store/ContactFab';
import '@/styles/mruk.css';
import '@/styles/skywood.css';
import '@/styles/season.css';
import { MessagesProvider } from '@/components/store/Messages';
import { CompareTray, type TrayItem } from '@/components/store/CompareTray';
import { SeasonMusic } from '@/components/store/SeasonMusic';
import { ToastProvider } from '@/components/store/Toast';
import { waLink } from '@/lib/format';
import { themeVars } from '@/lib/theme';
import { COMPARE_MAX, getCartCount, getCompareIds } from '@/server/cart';
import { getBrand, getCategories, getCms, getProducts, isBrandKey, photoFirst } from '@/server/catalog';
import { clientMessages } from '@/lib/i18n';
import { getLocale, getT } from '@/server/locale';
import { payLaterOn } from '@/server/paylater';
import { seasonOf } from '@/server/season';
import { stripPayLater } from '@bt/core';
import { currentCustomer } from '@/server/session';
import { brandImage, clip, DESC_MAX } from '@/server/seo';
import { MIDNIGHT } from '@/lib/new-year';
import { absUrl } from '@/lib/site';

export async function generateMetadata({ params }: { params: Promise<{ brand: string }> }): Promise<Metadata> {
  const { brand } = await params;
  if (!isBrandKey(brand)) return {};
  const [b, cms, payLater] = await Promise.all([getBrand(brand), getCms(brand), payLaterOn(brand)]);
  const img = brandImage(b, cms);
  const desc = clip((payLater ? cms.seo.desc : stripPayLater(cms.seo.desc)) || b.tagline, DESC_MAX);
  const sky = brand === 'skywood';
  return {
    title: { default: cms.seo.title || b.name, template: `%s · ${b.name}` },
    applicationName: b.name,
    // Browser tab, home-screen and install icons follow the brand being viewed.
    icons: sky
      ? { icon: [{ url: '/icons/skywood-32.png', sizes: '32x32' }, { url: '/icons/skywood-192.png', sizes: '192x192' }], apple: '/icons/skywood-apple.png' }
      : { icon: [{ url: '/icons/mruk-32.png', sizes: '32x32' }, { url: '/icons/icon-192.png', sizes: '192x192' }], apple: '/icons/mruk-apple.png' },
    manifest: sky ? '/icons/skywood.webmanifest' : '/manifest.webmanifest',
    appleWebApp: { capable: true, title: b.name, statusBarStyle: 'default' },
    description: desc,
    // Defaults for pages without their own; each indexable page sets canonical + OG via pageMeta().
    openGraph: { type: 'website', title: cms.seo.title || b.name, description: desc, siteName: b.name, locale: 'en_TZ', images: img ? [{ url: absUrl(img) }] : undefined },
    twitter: { card: 'summary_large_image', title: cms.seo.title || b.name, description: desc, images: img ? [absUrl(img)] : undefined },
  };
}

export async function generateViewport({ params }: { params: Promise<{ brand: string }> }): Promise<Viewport> {
  const { brand } = await params;
  return { themeColor: brand === 'skywood' ? '#111216' : '#1D2366' };
}

export default async function BrandLayout({ children, params }: { children: React.ReactNode; params: Promise<{ brand: string }> }) {
  const { brand: key } = await params;
  if (!isBrandKey(key)) notFound();
  const [brand, cms, cats, products, cartCount, cmp, customer, t, payLater, season] = await Promise.all([getBrand(key), getCms(key), getCategories(key), getProducts(key), getCartCount(key), getCompareIds(key), currentCustomer(), getT(), payLaterOn(key), seasonOf(key)]);
  // Seasonal theme (Admin › Settings): a data attribute the brand stylesheet dresses; nothing else changes.
  const seasonLabel = season === 'christmas' ? t('seasonChristmas') : '';
  // Instagram follow QR for the contact button (rendered on the server; no QR code in the browser bundle).
  const igQr = cms.social.instagram ? await QRCode.toString(cms.social.instagram, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#12164a', light: '#ffffff' } }) : '';
  const locale = await getLocale();
  // Only this brand's products that are still on sale count (stale or foreign ids in the cookie are ignored).
  const cmpItems: TrayItem[] = cmp.map((id) => products.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p).map((p) => ({ id: p.id, name: p.name, model: p.model, img: p.img }));
  const cmpCount = cmpItems.length;
  // Pay Later off: CMS copy that promises it is dropped (the announcement falls back to the service promise).
  const baseAnnouncement = payLater ? cms.announcement : stripPayLater(cms.announcement) || `${t('trustDelivery')} · ${t('trustWarranty')}`;
  const greeting = season === 'christmas' ? t('xmGreeting') : season === 'newyear' ? t(Date.now() < MIDNIGHT ? 'nySoon' : 'nyGreeting') : '';
  const announcement = greeting ? `${greeting} · ${baseAnnouncement}` : baseAnnouncement;
  const megaPromo = payLater ? cms.megaPromo : { ...cms.megaPromo, eyebrow: stripPayLater(cms.megaPromo.eyebrow), title: stripPayLater(cms.megaPromo.title) || cms.megaPromo.title };
  // Pay Later labels are not even sent to the browser while it is off.
  const pl = (s: string) => (payLater ? s : '');
  const mega: Record<string, MegaProduct[]> = Object.fromEntries(
    cats.map((c) => [c.id, photoFirst(products.filter((p) => p.cat === c.id)).slice(0, 4).map((p) => ({ id: p.id, model: p.model, name: p.name, sub: p.sub, price: p.price, img: p.img }))]),
  );
  const header: HeaderProps = {
    brand,
    cms: { announcement, megaPromo },
    cats,
    mega,
    cartCount,
    compareCount: cmpCount,
    user: customer ? { name: customer.name, phone: customer.phone, email: customer.email } : null,
    locale,
    payLater,
    season: seasonLabel,
    labels: {
      callCentre: t('callCentre'),
      track: t('trackOrder'),
      language: t('language'),
      suppliers: t('suppliersNearYou'),
      support: t('support'),
      signIn: t('signIn'),
      compare: t('compare'),
      cart: t('cart'),
      deals: t('deals'),
      allProducts: t('allProducts'),
      search: t('searchHint', { brand: brand.name }),
      searchShort: t('searchShort'),
      allCategories: t('allCategories'),
      menu: t('menu'),
      close: t('close'),
      featured: t('featured'),
      viewAllN: t('viewAllN'),
      productsN: t('productsN'),
      helpAndServices: t('helpAndServices'),
      account: t('account'),
      perMonth: pl(t('perMonthShort')),
      payLater: pl(t('payLater')),
      payLaterBy: pl(t('salaryAdvance')),
      payLaterHow: pl(t('payLaterHow')),
      payLaterEligibility: pl(t('payLaterEligibility')),
      payLaterFaq: pl(t('payLaterFaq')),
      payLaterSteps: payLater ? [t('plStep1'), t('plStep2'), t('plStep3'), t('plStep4'), t('plStep5')] : [],
    },
  };
  const menu: MobileMenuProps = {
    brand: key,
    brandName: brand.name,
    cats,
    announcement,
    locale,
    whatsapp: waLink(brand.whatsapp, `Hello ${brand.name}, I need help.`),
    compareCount: cmpCount,
    payLater,
    labels: {
      categories: t('categories'),
      shopAll: t('shopTitle'),
      payLaterHow: pl(t('payLaterHow')),
      chatWhatsApp: t('chatWhatsApp'),
      callCentre: t('callCentre'),
      language: t('language'),
      menu: t('menu'),
      close: t('close'),
      openMenu: t('openMenu'),
      search: t('searchHint', { brand: brand.name }),
      searchShort: t('searchShort'),
      productsN: t('productsN'),
      helpAndServices: t('helpAndServices'),
      deals: t('deals'),
      track: t('trackOrder'),
      suppliers: t('suppliersNearYou'),
      support: t('support'),
      compare: t('compare'),
      salaryAdvance: pl(t('salaryAdvance')),
      salaryAdvanceSub: pl(t('salaryAdvanceSub')),
      payLater: pl(t('payLater')),
    },
  };
  const sky = key === 'skywood';
  return (
    <div className={`brand-root ${archivo.variable} ${fraunces.variable}`} data-brand={key} data-season={season ?? undefined} style={themeVars(brand)}>
      <MessagesProvider messages={clientMessages(locale)}>
      <ToastProvider>
        <a href="#main" className="skip">
          {t('skipToContent')}
        </a>
        <AppBar brand={key} brandName={brand.name} searchLabel={t('searchShort')} season={seasonLabel} menu={sky ? <SkywoodMobileMenu {...menu} /> : <MrukMobileMenu {...menu} />} />
        {sky ? <SkywoodHeader {...header} /> : <MrukHeader {...header} />}
        <main id="main">{children}</main>
        <Footer brand={brand} cats={cats} t={t} social={cms.social} payLater={payLater} />
        <SubscribePopup brand={key} labels={subscribeLabels(t, brand.name)} close={t('pdClose')} logo={brand.logo} brandName={brand.name} offer={cms.offer} photo={sky ? '/img/lifestyle/skywood-pool.webp' : '/video/cat-mruk-washing.webp'} />
        <ContactFab
          brandName={brand.legal || brand.name}
          waHref={waLink(brand.whatsapp, `Hello ${brand.name}, I need help.`)}
          instagram={cms.social.instagram}
          qrSvg={igQr}
          labels={{ open: t('contactOpen'), close: t('close'), title: t('contactTitle'), sub: t('contactSub'), chat: t('chatWhatsApp'), follow: t('followInstagram'), scan: t('scanToFollow'), openIg: t('openInstagram') }}
        />
        {season === 'christmas' && <SeasonMusic play={t('xmMusicPlay')} stop={t('xmMusicStop')} />}
        <CompareTray brand={key} items={cmpItems} max={COMPARE_MAX} />
        <CookieConsent
          policyHref="/privacy"
          labels={{ title: t('ckTitle'), body: t('ckBody', { brand: brand.name }), short: t('ckShort'), policy: t('ckPolicy'), accept: t('ckAccept'), essential: t('ckEssential'), settings: t('ckSettings'), save: t('ckSave'), necessary: t('ckNecessary'), necessaryNote: t('ckNecessaryNote'), analytics: t('ckAnalytics'), analyticsNote: t('ckAnalyticsNote'), marketing: t('ckMarketing'), marketingNote: t('ckMarketingNote'), always: t('ckAlways') }}
        />
        <TabBar brand={key} cartCount={cartCount} labels={{ home: t('home'), shop: t('shop'), cart: t('cart'), account: t('account') }} />
        <RevealObserver />
      </ToastProvider>
      </MessagesProvider>
    </div>
  );
}

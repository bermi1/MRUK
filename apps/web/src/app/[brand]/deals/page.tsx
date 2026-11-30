import type { Metadata } from 'next';
import Link from 'next/link';
import { AddBundleButton } from '@/components/store/CartButtons';
import { ProductCard } from '@/components/store/brands/ProductCard';
import { PayLaterBanner } from '@/components/store/PayLaterBanner';
import { PImg } from '@/components/store/PImg';
import { fmt } from '@/lib/format';
import type { BrandKey } from '@/lib/types';
import { getBrand, getBundles, getFlashDeals } from '@/server/catalog';
import { hasPhoto } from '@/lib/photo';
import { brandTitle, pageMeta } from '@/server/seo';
import { getT } from '@/server/locale';
import { payLaterOn } from '@/server/paylater';
import { productLabel } from '@/lib/site';

export async function generateMetadata({ params }: { params: Promise<{ brand: string }> }): Promise<Metadata> {
  const { brand: key } = (await params) as { brand: BrandKey };
  const [brand, bundles, flash, payLater] = await Promise.all([getBrand(key), getBundles(key), getFlashDeals(key), payLaterOn(key)]);
  const top = Math.max(0, ...bundles.map((b) => b.save), ...flash.map((f) => f.off));
  const lead = flash.find((f) => f.img) ?? bundles.flatMap((b) => b.items).find((p) => p.img);
  return pageMeta({
    brand,
    path: '/deals',
    title: brandTitle('Deals, flash sales and bundles', brand.name),
    description: `${brand.name} deals in Tanzania: ${flash.length} flash deals and ${bundles.length} bundles${top ? `, save up to ${top}%` : ''}. Prices in TZS${payLater ? ', pay in full or monthly' : ''}.`,
    images: lead ? [{ url: lead.img, alt: productLabel(lead) }] : undefined,
  });
}

export default async function DealsPage({ params }: { params: Promise<{ brand: string }> }) {
  const { brand: key } = (await params) as { brand: BrandKey };
  const [allBundles, allFlash, t, payLater] = await Promise.all([getBundles(key), getFlashDeals(key), getT(), payLaterOn(key)]);
  // Only complete sets whose every piece has a photo that loads and is in stock (no empty boxes, no single-item "bundles").
  const bundles = allBundles.filter((d) => d.items.length > 1 && d.items.every((p) => hasPhoto(p.img) && p.stock > 0));
  // Flash deals with a photo, in-stock first.
  const flash = allFlash.filter((p) => hasPhoto(p.img)).sort((a, c) => Number(c.stock > 0) - Number(a.stock > 0));
  return (
    <div className="wrap" style={{ paddingTop: 20 }}>
      <section className="deals-hero">
        <div style={{ position: 'absolute', right: -120, top: -120, width: 420, height: 420, borderRadius: '50%', background: 'rgba(255,255,255,.05)' }} />
        <div>
          <span className="mono" style={{ fontSize: 12, letterSpacing: '.16em', opacity: 0.75 }}>
            DEALS, BUNDLES AND OFFERS
          </span>
          <h1 className="deals-h1">Save more when you buy together.</h1>
        </div>
        <p className="deals-sub">{t('flashDealsSub')}</p>
      </section>
      {bundles.length > 0 && <h2 className="deals-h2">Bundle packages</h2>}
      {bundles.length > 0 && <div className="deals-grid" style={{ marginTop: 18, ['--n' as string]: Math.min(Math.max(bundles.length, 1), 3) }}>
        {bundles.map((b) => (
          <article key={b.title} className="deal-bundle" style={{ border: '1px solid var(--border)', borderRadius: 26, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', height: 200, gap: 2, background: 'var(--border)' }}>
              {b.items.slice(0, 3).map((t) => (
                <Link key={t.id} href={`/${key}/p/${t.id}`} style={{ flex: 1, position: 'relative' }}>
                  <PImg src={t.img} alt={t.name} model={t.model} size="sm" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} />
                </Link>
              ))}
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
              <div className="row">
                <span style={{ fontSize: 19, fontWeight: 600 }}>{b.title}</span>
                <span className="badge deal-save">
                  Save {b.save}%
                </span>
              </div>
              {b.items.map((l) => (
                <div key={l.id} className="row" style={{ fontSize: 13.5, color: 'var(--muted2)' }}>
                  <span>{l.name}</span>
                  <span>{fmt(l.price)}</span>
                </div>
              ))}
              <div className="row" style={{ alignItems: 'flex-end', marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <div>
                  <div style={{ fontSize: 13, color: 'var(--muted)', textDecoration: 'line-through' }}>{fmt(b.was)}</div>
                  <div style={{ fontSize: 22, fontWeight: 600 }}>{fmt(b.now)}</div>
                </div>
                <AddBundleButton brand={key} ids={b.items.map((p) => p.id)} />
              </div>
            </div>
          </article>
        ))}
      </div>}
      {flash.length > 0 && (
        <>
          <h2 className="deals-h2">Flash deals</h2>
          <div className={key === 'skywood' ? 'deals-grid deals-flash' : 'grid-4'} style={{ marginTop: 18, ['--n' as string]: Math.min(Math.max(flash.length, 3), 4) }}>
            {flash.slice(0, 8).map((p) =>
              key === 'skywood' ? (
                <ProductCard key={p.id} p={p} brand="skywood" price={p.dealPrice} was={p.price} badge={`−${p.off}%`} perMonth="" />
              ) : (
              <Link key={p.id} href={`/${key}/p/${p.id}`} className="ptile shade-tb" style={{ height: 320 }}>
                <PImg src={p.img} alt={p.name} model={p.model} size="lg" />
                <span className="badge deal-off" style={{ position: 'absolute', left: 14, top: 14, zIndex: 2 }}>
                  −{p.off}%
                </span>
                <div style={{ position: 'absolute', left: 16, right: 16, bottom: 16, zIndex: 2 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{p.name}</div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', marginTop: 6 }}>
                    <span style={{ fontSize: 18, fontWeight: 700 }}>{fmt(p.dealPrice)}</span>
                    <span style={{ fontSize: 13, opacity: 0.6, textDecoration: 'line-through' }}>{fmt(p.price)}</span>
                  </div>
                </div>
              </Link>
              ),
            )}
          </div>
        </>
      )}
      {payLater && <PayLaterBanner brand={key} title={t('salaryAdvance')} sub={t('swAdvanceBody')} cta={t('payLaterHow')} href={`/${key}/pay-later`} />}
      <div className="grid-2" style={{ marginTop: 16 }}>
        <div style={{ borderRadius: 22, background: 'var(--surface)', padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Free delivery in Dar</div>
          <div style={{ fontSize: 13, color: 'var(--muted2)', marginTop: 3 }}>On orders over TZS 500,000</div>
        </div>
        <div style={{ borderRadius: 22, background: 'var(--surface)', padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Showroom pickup</div>
          <div style={{ fontSize: 13, color: 'var(--muted2)', marginTop: 3 }}>Reserve online, collect in 24 hours</div>
        </div>
      </div>
    </div>
  );
}

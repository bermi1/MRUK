import Link from 'next/link';
import type { ProductView } from '@/lib/types';
import { fmt } from '@/lib/format';
import { AddButton, CompareToggle } from './CartButtons';
import { PImg } from './PImg';
import { productLabel } from '@/lib/site';
import { StockNote } from './StockNote';
import { PriceSoon } from './PriceSoon';
import { isPriced } from '@/lib/priced';

/** Brand contact used by the "price coming soon" action. */
export type AskCtx = { whatsapp: string | null | undefined; brandName: string };

/** Category grid tile (prototype: 300px tall, image cover, gradient, meta at the bottom). `payLater` false hides the monthly line. */
export function ProductTile({ p, brand, inCompare, months = 3, payLater, ask }: { p: ProductView; brand: string; inCompare: boolean; months?: number; payLater: boolean; ask?: AskCtx }) {
  const priced = isPriced(p);
  return (
    <div className="ptile shade-tb" data-testid="product-tile">
      <Link href={`/${brand}/p/${p.id}`} className="stretch" aria-label={priced ? `${p.name}, ${fmt(p.price)}` : p.name} />
      <PImg src={p.img} alt={productLabel(p)} model={p.model} sub={p.sub} size="lg" sizes={brand === 'mruk' ? '(max-width: 767px) calc(50vw - 28px), 320px' : '(max-width: 767px) 46vw, 320px'} />
      <div className="tags">
        <span className="glass">{p.sub.toUpperCase()}</span>
        <CompareToggle brand={brand} id={p.id} name={p.name} on={inCompare} />
      </div>
      <div className="meta">
        <div className="mono pt-model" style={{ fontSize: 11, opacity: 0.7 }}>
          {p.model}
        </div>
        <div className="pt-name" style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.2, marginTop: 3 }}>{p.name}</div>
        {/* Stock note ("Only N left" / "Out of stock") on its own line so it never collides with the prices. */}
        {priced && <StockNote stock={p.stock} className="tile-stock" />}
        {!priced ? (
          <div style={{ marginTop: 8 }}>
            <PriceSoon whatsapp={ask?.whatsapp} brandName={ask?.brandName ?? ''} p={p} />
          </div>
        ) : (
        <div className="row pt-buy" style={{ alignItems: 'flex-end', marginTop: 8 }}>
            <div className="pt-buy-p" style={{ minWidth: 0 }}>
              <div className="pt-price" style={{ fontSize: 15, fontWeight: 600 }}>
                <span>{fmt(p.price)}</span>
                {p.off > 0 && <s style={{ fontSize: 12, fontWeight: 500, opacity: 0.75 }}>{fmt(p.listPrice)}</s>}
              </div>
              {payLater && (
                <div className="monthly-light" style={{ fontSize: 11.5 }}>
                  {fmt(p.price / months)}/mo
                </div>
              )}
            </div>
            {p.stock > 0 && <AddButton brand={brand} id={p.id} name={p.name} />}
          </div>
          )}
      </div>
    </div>
  );
}

export function ProductRow({ p, brand, inCompare, months = 3, payLater, ask }: { p: ProductView; brand: string; inCompare: boolean; months?: number; payLater: boolean; ask?: AskCtx }) {
  const priced = isPriced(p);
  return (
    <div className="lrow" style={{ gridTemplateColumns: '120px 1fr auto', borderRadius: 20, padding: '10px 16px 10px 10px', gap: 16 }}>
      <Link href={`/${brand}/p/${p.id}`} className="stretch" aria-label={priced ? `${p.name}, ${fmt(p.price)}` : p.name} />
      <PImg src={p.img} alt="" model={p.model} sub={p.sub} size="sm" style={{ height: 120 }} />
      <div style={{ minWidth: 0 }}>
        <div className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
          {p.model}
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, marginTop: 2 }}>{p.name}</div>
        <div style={{ fontSize: 13, color: 'var(--muted2)', marginTop: 6 }}>{p.features.join(' · ')}</div>
        {priced && <StockNote stock={p.stock} />}
        <CompareToggle brand={brand} id={p.id} name={p.name} on={inCompare} long className="cmp-link" />
      </div>
      {!priced ? (
        <PriceSoon whatsapp={ask?.whatsapp} brandName={ask?.brandName ?? ''} p={p} variant="row" />
      ) : (
      <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>
          {p.off > 0 && <s style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--muted)', marginRight: 6 }}>{fmt(p.listPrice)}</s>}
          {fmt(p.price)}
        </div>
        {payLater && (
          <div className="monthly" style={{ fontSize: 12 }}>
            {fmt(p.price / months)}/mo
          </div>
        )}
        {p.stock > 0 && <AddButton brand={brand} id={p.id} name={p.name} className="btn btn-primary btn-sm" label="Add" />}
      </div>
      )}
    </div>
  );
}

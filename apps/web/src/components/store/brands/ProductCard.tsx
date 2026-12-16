import { MAX_ADVANCE_TERM } from '@bt/core';
import Link from 'next/link';
import type { ProductView } from '@/lib/types';
import { fmt } from '@/lib/format';
import { img } from '@/lib/img';
import { AddButton, CompareToggle } from '../CartButtons';
import { PlusIcon, Stars } from '../../icons';
import { PImg } from '../PImg';
import { StockNote } from '../StockNote';
import { PriceSoon } from '../PriceSoon';
import { isPriced } from '@/lib/priced';
import kinds from '@/lib/image-kinds.json';

// Hover photo follows the same rule as the main one: white-background shots blend into the tile, photos fill it.
const ALT_FLAT = new Set<string>(kinds.flat);
const ALT_PHOTO = new Set<string>(kinds.photo);
const altKind = (src: string) => (ALT_PHOTO.has(src) ? 'k-photo' : ALT_FLAT.has(src) ? 'k-flat' : '');

/** Mr UK phone grid: 2 columns in 16px gutters with a 12px gap, photo inset 6px → (100vw − 56px) / 2. */
export const MRUK_GRID_SIZES = '(max-width: 767px) calc(50vw - 28px), 320px';
/** Mr UK phone rails: cards are 62% of (100vw − 32px), photo inset 6px each side. */
export const MRUK_RAIL_SIZES = '(max-width: 767px) calc(62vw - 32px), 320px';

/**
 * `perMonth` empty (Pay Later switched off) hides the monthly line.
 * Vertical product card used on both brand homes. Same data and actions; each brand's
 * stylesheet gives it its own look (.pc-mruk: bold retail card; .pc-skywood: quiet gallery card).
 */
export function ProductCard({ p, brand, badge, was, price, perMonth, inCompare, ask, sizes }: { ask?: { whatsapp: string | null | undefined; brandName: string }; sizes?: string; p: ProductView; brand: 'mruk' | 'skywood'; badge?: string; was?: number; price?: number; perMonth: string; inCompare?: boolean }) {
  const priced = isPriced(p);
  const now = price ?? p.price;
  // Flash deals: show the list price struck through and the saving, the same price the cart charges.
  const old = was ?? (p.off > 0 ? p.listPrice : undefined);
  const tag = badge ?? (p.off > 0 ? `−${p.off}%` : undefined);
  return (
    <article className={`pc pc-${brand}`}>
      <Link href={`/${brand}/p/${p.id}`} className="stretch" aria-label={priced ? `${p.name}, ${fmt(now)}` : p.name} />
      <div className="pc-media">
        {p.images[1] && <img className={`pc-alt ${altKind(p.images[1])}`} src={img(p.images[1], 384)} alt="" loading="lazy" decoding="async" />}
        <PImg src={p.img} alt="" model={p.model} sub={p.sub} size="md" sizes={sizes ?? (brand === 'mruk' ? MRUK_GRID_SIZES : '(max-width: 767px) 46vw, 320px')} />
        {tag && <span className="pc-badge">{tag}</span>}
        {inCompare !== undefined && (
          <span className="pc-cmp">
            <CompareToggle brand={brand} id={p.id} name={p.name} on={inCompare} />
          </span>
        )}
      </div>
      <div className="pc-body">
        <span className="pc-model">{p.model}</span>
        <h3 className="pc-name">{p.name}</h3>
        {p.reviews > 0 && (
          <span className="pc-rate">
            <Stars value={p.rating} size={12} /> {p.rating.toFixed(1)} <span>({p.reviews})</span>
          </span>
        )}
        {priced && <StockNote stock={p.stock} className="pc-stock" />}
        <div className="pc-foot">
          {!priced ? (
            <PriceSoon whatsapp={ask?.whatsapp} brandName={ask?.brandName ?? ''} p={p} />
          ) : (
            <>
          <div>
            <div className="pc-price">
              {fmt(now)}
              {old && old > now && <s>{fmt(old)}</s>}
            </div>
            {perMonth && <div className="pc-mo">{perMonth.replace('{amount}', fmt(now / MAX_ADVANCE_TERM))}</div>}
          </div>
          {p.stock > 0 && <AddButton brand={brand} id={p.id} name={p.name} className="pc-add" label={<PlusIcon size={18} strokeWidth={1.8} />} />}
            </>
          )}
        </div>
      </div>
    </article>
  );
}

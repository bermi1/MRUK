'use client';
import { useEffect, useRef, useState } from 'react';
import { modelShort } from '@/lib/format';
import { img, imgLadder, recheckBroken } from '@/lib/img';
import kinds from '@/lib/image-kinds.json';

// Bundled photos without transparency: 'flat' (white background) blends into the tile, 'photo' fills the frame.
const FLAT = new Set<string>(kinds.flat);
const PHOTO = new Set<string>(kinds.photo);
const kindOf = (src: string) => (PHOTO.has(src) ? 'k-photo' : FLAT.has(src) ? 'k-flat' : '');

/**
 * Product image on a brand-coloured tile. Remote photos that fail to load
 * fall back to the prototype's model-number tile. `sizes` is the rendered width (CSS sizes syntax); pass it
 * where the layout is known so phones (2x screens) don't fetch a desktop-sized photo. Default: the size's width.
 */
const W1 = { xs: 96, sm: 256, md: 384, lg: 640, xl: 828 } as const;
const W2 = { xs: 256, sm: 640, md: 828, lg: 1200, xl: 1920 } as const;

export function PImg({ src, alt, model, sub, size = 'md', cover = false, className = '', style, sizes }: { src: string; alt: string; model: string; sub?: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; cover?: boolean; className?: string; style?: React.CSSProperties; sizes?: string }) {
  const [broken, setBroken] = useState(false);
  // `is-loading` lets a brand stylesheet show a skeleton in the (fixed-size) frame until the photo arrives.
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // Catch images that loaded or failed before hydration (onLoad/onError fired before React attached).
  useEffect(() => {
    const i = ref.current;
    if (i && i.complete) {
      if (i.naturalWidth === 0) recheckBroken(i, src, () => setBroken(true));
      else setLoaded(true);
    } else setLoaded(false);
  }, [src]);
  const show = src && !broken;
  const fs = { xs: 11, sm: 13, md: 16, lg: 26, xl: 72 }[size];
  return (
    <div className={`pimg ${cover ? 'cover' : ''} ${show ? kindOf(src) : ''} ${show && !loaded ? 'is-loading' : ''} ${className}`} style={style}>
      {show ? (
        <img ref={ref} src={img(src, W1[size])} srcSet={imgLadder(src, size === 'xs' ? 96 : 256, W2[size])} sizes={sizes ?? `${W1[size]}px`} alt={alt} loading={size === 'xl' ? 'eager' : 'lazy'} fetchPriority={size === 'xl' ? 'high' : undefined} decoding="async" onLoad={() => setLoaded(true)} onError={() => setBroken(true)} />
      ) : (
        <div className={`ph ph-${size}`} style={{ fontSize: fs, padding: size === 'xl' ? 40 : size === 'lg' ? 18 : 10 }}>
          {sub && (size === 'lg' || size === 'xl') && <span className="sub">{sub.toUpperCase()}</span>}
          <span className="ph-model">{size === 'xl' ? model : modelShort(model)}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Product and banner photos come from the brands' websites as large PNG/JPEG files.
 * Route them through the Next.js image optimiser so phones get a resized WebP/AVIF
 * (much smaller on slow 3G). Public uploads (admin product photos, stored up to 1600px) go through it too,
 * so a phone card gets a ~10 KB variant instead of the full upload. Logos and data/blob URLs are left as they are.
 */
const OPTIMISE = /^(https:\/\/www\.(mruk|skywood)\.co\.tz\/|\/img\/|\/api\/files\/public\/[^?#]+\.(webp|jpe?g|png)$)/;

/** Widths must be in Next's default image/device sizes. */
export type ImgWidth = 96 | 128 | 256 | 384 | 640 | 828 | 1080 | 1200 | 1920;

export function img(src: string, w: ImgWidth, q = 70): string {
  if (!src || !OPTIMISE.test(src)) return src;
  return `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=${q}`;
}

/** srcSet for 1x/2x screens, or undefined when the image isn't optimised. */
export function imgSet(src: string, w1: ImgWidth, w2: ImgWidth): string | undefined {
  if (!src || !OPTIMISE.test(src)) return undefined;
  return `${img(src, w1)} ${w1}w, ${img(src, w2)} ${w2}w`;
}

const LADDER: readonly ImgWidth[] = [96, 128, 256, 384, 640, 828, 1080, 1200, 1920];

/** srcSet with every width from `min` to `max`, so the browser can pick the one that fits `sizes` and the screen. */
export function imgLadder(src: string, min: ImgWidth, max: ImgWidth): string | undefined {
  if (!src || !OPTIMISE.test(src)) return undefined;
  return LADDER.filter((w) => w >= min && w <= max)
    .map((w) => `${img(src, w)} ${w}w`)
    .join(', ');
}

/**
 * For an image that already looks broken when its component starts. The optimiser may have refused it (402) moments
 * ago, with the swap to the original file (IMG_FALLBACK, app/layout.tsx) still under way: use the original, and
 * report the photo as broken only when that file fails too.
 */
export function recheckBroken(i: HTMLImageElement, original: string, onBroken: () => void): void {
  const used = new URL(i.currentSrc || i.src, location.href);
  const file = (used.pathname === '/_next/image' && used.searchParams.get('url')) || original;
  if (used.pathname === '/_next/image') {
    i.parentElement?.querySelectorAll(':scope > source').forEach((s) => s.removeAttribute('srcset'));
    i.removeAttribute('srcset');
    i.src = file;
  }
  const probe = new Image();
  probe.onerror = onBroken;
  probe.src = file;
}

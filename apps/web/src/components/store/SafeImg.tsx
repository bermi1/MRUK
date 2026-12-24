'use client';
import { useEffect, useRef, useState } from 'react';
import { img, recheckBroken } from '@/lib/img';

/** Decorative image that disappears instead of showing a broken icon when the URL fails. */
export function SafeImg(props: React.ImgHTMLAttributes<HTMLImageElement>) {
  const [ok, setOk] = useState(true);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const i = ref.current;
    if (i && i.complete && i.naturalWidth === 0 && typeof props.src === 'string') recheckBroken(i, props.src, () => setOk(false));
  }, [props.src]);
  if (!ok || !props.src) return null;
  // eslint-disable-next-line jsx-a11y/alt-text
  return <img ref={ref} loading="lazy" decoding="async" {...props} src={typeof props.src === 'string' ? img(props.src, 640) : props.src} onError={() => setOk(false)} />;
}

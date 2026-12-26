import type { Metadata } from 'next';
import { publicUrl } from '@/lib/site';
import type { BrandKey } from '@/lib/types';
import { getBrand } from '@/server/catalog';
import { pageMeta } from '@/server/seo';
import BrandHome from '../page';

/**
 * The link in the New Year 2027 SMS (www.mruk.co.tz/2027, www.skywood.co.tz/2027): the normal home page with
 * the New Year picture as its link preview. og:url must be this address, or Facebook reads the home page instead;
 * the canonical stays the home page, so search engines see one page.
 */
export async function generateMetadata({ params }: { params: Promise<{ brand: string }> }): Promise<Metadata> {
  const { brand: key } = (await params) as { brand: BrandKey };
  const brand = await getBrand(key);
  const meta = pageMeta({
    brand,
    path: '/2027',
    title: `Heri ya Mwaka Mpya 2027 · ${brand.name}`,
    description: `${brand.name} inakutakia wewe na familia yako heri ya Mwaka Mpya 2027. Karibu utembelee duka letu mtandaoni.`,
    images: [{ url: `/img/season/share-newyear-${key}.jpg`, alt: `Heri ya Mwaka Mpya 2027 kutoka ${brand.name}`, width: 1200, height: 630 }],
  });
  return { ...meta, alternates: { canonical: publicUrl(key) } };
}

export default BrandHome;

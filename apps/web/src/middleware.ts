import { NextResponse, type NextRequest } from 'next/server';
import { HOST_BRAND } from '@/lib/site';

/**
 * 1. Brand by host: shop.mruk.co.tz → /mruk/*, shop.skywood.co.tz → /skywood/*.
 * 2. Strict Content-Security-Policy with a per-request nonce.
 * 3. Cheap gate for /admin (real session checks run on the server).
 */

/**
 * Single-brand deployments: the Mr UK and Skywood sites are separate Vercel projects
 * built from this one codebase and sharing one database. STORE_BRAND=mruk|skywood
 * makes "/" that brand's home and sends visitors of the other brand's pages to
 * OTHER_STORE_URL (the sister site). Unset = both brands on one site (development).
 */
const STORE_BRAND = process.env.STORE_BRAND === 'mruk' || process.env.STORE_BRAND === 'skywood' ? process.env.STORE_BRAND : undefined;
const OTHER_BRAND = STORE_BRAND === 'mruk' ? 'skywood' : STORE_BRAND === 'skywood' ? 'mruk' : undefined;

// Served from the site root in every mode (not rewritten under /<brand>): includes the SEO files
// (robots.txt, sitemap.xml, llms.txt, llms-full.txt) and the shared privacy notice.
const PASS_THROUGH = /^\/(mruk|skywood|admin|azania|api|_next|brand|img|video|audio|icons|sw\.js|manifest\.webmanifest|favicon|robots\.txt|sitemap\.xml|llms\.txt|llms-full\.txt|privacy|offline)/;

function csp(nonce: string, dev: boolean) {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // Inline style attributes are used for brand theming; no inline scripts are allowed.
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: https://www.mruk.co.tz https://www.skywood.co.tz`,
    `media-src 'self' blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'${dev ? ' ws:' : ''}`,
    `frame-src https://maps.google.com https://www.google.com`,
    `frame-ancestors ${process.env.AZANIA_FRAME_ANCESTORS || "'self'"}`,
    `form-action 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function middleware(req: NextRequest) {
  const url = req.nextUrl.clone();
  const host = (req.headers.get('host') ?? '').split(':')[0]!.toLowerCase();
  const brand = HOST_BRAND[host] ?? STORE_BRAND;

  if (OTHER_BRAND && (url.pathname === `/${OTHER_BRAND}` || url.pathname.startsWith(`/${OTHER_BRAND}/`))) {
    const other = process.env.OTHER_STORE_URL;
    // The sister site is single-brand too: land on its canonical, prefix-less URL in one hop.
    if (other) return NextResponse.redirect(new URL((url.pathname.slice(OTHER_BRAND.length + 1) || '/') + url.search, other), 308);
    url.pathname = `/${STORE_BRAND}`;
    return NextResponse.redirect(url, 307);
  }

  if (url.pathname.startsWith('/admin') && !url.pathname.startsWith('/admin/login') && !url.pathname.startsWith('/admin/join/') && !req.cookies.get('bt_staff')) {
    url.pathname = '/admin/login';
    return NextResponse.redirect(url);
  }

  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce, process.env.NODE_ENV !== 'production');
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', policy);

  let res: NextResponse;
  if (brand && !PASS_THROUGH.test(url.pathname)) {
    url.pathname = `/${brand}${url.pathname === '/' ? '' : url.pathname}`;
    res = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  } else {
    res = NextResponse.next({ request: { headers: requestHeaders } });
  }
  res.headers.set('Content-Security-Policy', policy);
  return res;
}

export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }] }],
};

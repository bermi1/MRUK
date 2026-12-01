export type BrandKey = 'mruk' | 'skywood';

export interface BrandView {
  key: BrandKey;
  name: string;
  legal: string;
  domain: string;
  tagline: string;
  whatsapp: string;
  supportEmail: string;
  heroImg: string;
  primary: string;
  dark: string;
  soft: string;
  ink: string;
  accent: string;
  hi: string;
  r: string;
  rs: string;
  head: string;
  track: string;
  logo: string;
}

export interface CategoryView {
  id: string;
  name: string;
  short: string;
  img: string;
  /** Staff-set hero film and poster ('' = code default / image hero). */
  video: string;
  videoPoster: string;
  subs: string[];
  count: number;
}

export interface ProductView {
  id: string;
  brand: BrandKey;
  cat: string;
  catName: string;
  sub: string;
  model: string;
  name: string;
  /** What the customer pays today: the list price less any live flash deal (same rule as the cart). */
  price: number;
  /** Catalogue (list) price before any flash deal. Equal to price when there is no deal. */
  listPrice: number;
  /** Live flash-deal percentage off; 0 = no deal. */
  off: number;
  stock: number;
  features: string[];
  description?: string;
  specs?: { label: string; value: string }[];
  img: string;
  images: string[];
  /** Optional product video (Admin › Products); empty = the category's film, if any. */
  video?: string;
  tag: string;
  rating: number;
  reviews: number;
  hidden: boolean;
  createdAt: string;
  /** Last catalogue change (ISO); sitemap lastmod. Optional for views built outside the catalogue. */
  updatedAt?: string;
}

export interface HeroSlide {
  pid: string;
  eyebrow: string;
  title: string;
  sub: string;
  img: string;
  /* Optional (added for the brand redesign; getCms() fills safe defaults, admin may omit them). */
  /** Button label; empty = "Shop now" in the shopper's language. */
  cta?: string;
  /** Button link: a store path ("/mruk/deals") or https URL; empty = the linked product (pid). */
  href?: string;
  /** Price shown on the slide; null/absent = the linked product's live price, 0 = hide the price. */
  price?: number | null;
  /** Separate phone image (portrait works best); empty = img. */
  imgMobile?: string;
  /** "product" = cut-out product photo on the brand's set; "photo" = full-bleed photograph (lifestyle/banner). */
  layout?: 'product' | 'photo';
  /** Text colour over a photo: "dark" = light text on a darkened image, "light" = dark text on a light image. */
  theme?: 'dark' | 'light';
  /** Copy alignment on wide screens. */
  align?: 'left' | 'center' | 'right';
  /** Focal point of a photo as CSS object-position, e.g. "50% 40%". */
  focal?: string;
  /** Optional muted background video (uploaded mp4/webm, /api/files/public/...); empty = none. */
  video?: string;
  /** Poster image shown before/instead of the video; empty = the slide image. */
  videoPoster?: string;
  /** Optional background music (uploaded mp3). Never autoplays: the shopper turns it on. */
  audio?: string;
}

export interface CmsView {
  announcement: string;
  hero: HeroSlide[];
  megaPromo: { eyebrow: string; title: string; cta: string; cat: string };
  /** Seasonal offer (e.g. Christmas): left panel of the subscribe pop-up and the home offer banner. */
  offer: { on: boolean; eyebrow: string; title: string; sub: string; cta: string; href: string; img: string };
  deals: { title: string; items: string[]; save: number; tag?: string }[];
  seo: { title: string; desc: string; img: string };
  hot: string[];
  /** Social profile links shown in the footer (empty = hidden). */
  social: SocialLinks;
  /** About page: company story, activities and awards (Admin › CMS › About). */
  about: AboutView;
}

export interface AwardView {
  title: string;
  org: string;
  year: string;
  recipient: string;
  img: string;
}

export interface AboutView {
  headline: string;
  intro: string;
  /** Paragraphs, separated by a blank line in the editor. */
  story: string;
  facts: { label: string; value: string }[];
  activities: { title: string; text: string }[];
  awards: AwardView[];
  /** Leadership shown on the About page (photo optional). */
  leaders: { name: string; role: string; bio: string; img: string }[];
  /** Optional: short line above the headline, mission, vision, values, where to find us, closing line. */
  eyebrow: string;
  mission: string;
  vision: string;
  values: { title: string; text: string }[];
  visit: string;
  closing: string;
}

export const SOCIAL_KEYS = ['facebook', 'instagram', 'tiktok', 'youtube', 'x', 'linkedin'] as const;
export type SocialLinks = Record<(typeof SOCIAL_KEYS)[number], string>;

export interface CartLine {
  productId: string;
  qty: number;
  name: string;
  model: string;
  price: number;
  listPrice: number;
  img: string;
  stock: number;
  sub: string;
}

export interface CartView {
  brand: BrandKey;
  lines: CartLine[];
  region: string;
  months: number;
  discountCode: string | null;
  discountError: string | null;
  bundles: { title: string; sets: number; saving: number }[];
  subtotal: number;
  discount: number;
  delivery: number;
  total: number;
  count: number;
}

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string; field?: string; code?: string; attemptsLeft?: number };

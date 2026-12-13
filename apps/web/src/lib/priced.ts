/**
 * The ONE price rule of the storefront: a product is on sale only when it has a price above zero.
 * Products with photos but no price yet are shown with a "price coming soon" treatment and cannot be bought;
 * the normal price and buying UI return automatically as soon as a price > 0 is saved.
 */
export const isPriced = (p: { price: number }): boolean => Number.isFinite(p.price) && p.price > 0;

/** WhatsApp link (wa.me) that asks the brand for the price of one product; null when the brand has no number. */
export function priceAskLink(whatsapp: string | null | undefined, brandName: string, p: { model: string; name: string }): string | null {
  const digits = (whatsapp ?? '').replace(/\D/g, '');
  if (digits.length < 9) return null;
  const text = `Hello ${brandName}, please share the price of ${p.model} ${p.name}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

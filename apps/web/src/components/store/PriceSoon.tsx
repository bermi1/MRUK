import { getT } from '@/server/locale';
import { priceAskLink } from '@/lib/priced';

/**
 * Shown instead of a price while a photographed product has no price yet. One calm label and one action:
 * ask the brand on WhatsApp (prefilled with the model), or "Ask in showroom" when the brand has no number.
 * Disappears by itself once a price > 0 is saved (callers render it only for unpriced products).
 */
export async function PriceSoon({ whatsapp, brandName, p, variant = 'card' }: { whatsapp: string | null | undefined; brandName: string; p: { model: string; name: string }; variant?: 'card' | 'row' | 'pdp' }) {
  const t = await getT();
  const href = priceAskLink(whatsapp, brandName, p);
  return (
    <div className={`psoon psoon-${variant}`} data-testid="price-soon">
      <span className="psoon-label">{t('priceSoon')}</span>
      {variant === 'pdp' && <p className="psoon-note">{t('priceSoonNote')}</p>}
      {href ? (
        <a className="psoon-ask" href={href} target="_blank" rel="noopener noreferrer" data-testid="price-ask">
          {t('priceAskWa')}
        </a>
      ) : (
        <span className="psoon-ask psoon-ask-static" data-testid="price-ask">
          {t('priceAskShowroom')}
        </span>
      )}
    </div>
  );
}

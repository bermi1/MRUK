import type { Metadata } from 'next';
import { defaultCheckoutMethod } from '@bt/core';
import { CheckoutFlow } from '@/components/store/CheckoutFlow';
import { formatTzPhone } from '@/lib/format';
import type { BrandKey } from '@/lib/types';
import { getCart } from '@/server/cart';
import { getBrand } from '@/server/catalog';
import { PAY_LATER_KEYS } from '@/lib/i18n';
import { getT } from '@/server/locale';
import { payLaterOn } from '@/server/paylater';
import { currentCustomer } from '@/server/session';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false } };

export default async function CheckoutPage({ params, searchParams }: { params: Promise<{ brand: string }>; searchParams: Promise<{ method?: string; app?: string; az?: string }> }) {
  const { brand: key } = (await params) as { brand: BrandKey };
  const sp = await searchParams;
  const [brand, cart, customer, t, payLater] = await Promise.all([getBrand(key), getCart(key), currentCustomer(), getT(), payLaterOn(key)]);
  // Never preselect a method that is not on offer (Azania Bank methods while Pay Later is off, pay on delivery outside Dar es Salaam).
  const method = defaultCheckoutMethod(payLater, cart.region, sp.method);
  return (
    <div className="wrap page-top" style={{ maxWidth: 1200 }}>
      <h1 className="h1 no-print" style={{ marginTop: 0 }}>
        {t('checkout')}
      </h1>
      <CheckoutFlow
        brand={{ key, name: brand.name, legal: brand.legal, logo: brand.logo }}
        cart={cart}
        prefill={{ name: customer?.name ?? '', phone: customer ? formatTzPhone(customer.phone) : '', email: customer?.email ?? '' }}
        initialMethod={method}
        channel={sp.az ? 'azania' : sp.app ? 'app' : 'web'}
        payLater={payLater}
        plLabels={payLater ? (Object.fromEntries(PAY_LATER_KEYS.map((k) => [k, t(k)])) as Record<(typeof PAY_LATER_KEYS)[number], string>) : null}
      />
    </div>
  );
}

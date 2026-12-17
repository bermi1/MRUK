'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { isRegion } from '@bt/core';
import { addToCart, clearCart, updateCartSettings } from '@/server/cart';
import { payLaterLive } from '@/server/paylater';
import type { ActionResult } from '@/lib/types';
import { integrations } from '@/server/integrations';
import { azaniaCustomerRef, demoSignInAllowed, endAzaniaSession, mintDemoToken, startAzaniaSession } from '@/server/mini/azania';
import { CheckoutError } from '@/server/orders';
import { limit, RateLimitError } from '@/server/ratelimit';

const buyZ = z.object({
  brand: z.enum(['mruk', 'skywood']),
  productId: z.string().regex(/^[a-z0-9-]{1,80}$/, 'Unknown product'),
  region: z.string().max(40).refine(isRegion, 'Choose a delivery region'),
});

function fail(e: unknown): { ok: false; error: string; field?: string } {
  if (e instanceof CheckoutError) return { ok: false, error: e.message, field: e.field };
  if (e instanceof RateLimitError) return { ok: false, error: e.message };
  if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? 'Check your choices and try again', field: String(e.issues[0]?.path[0] ?? '') };
  // No PII: log only the error class/message.
  console.error('[mini]', e instanceof Error ? e.message : 'unknown error');
  return { ok: false, error: 'Something went wrong. Please try again.' };
}

/** Non-production only: sign in as the mock bank customer (Neema Mushi). */
export async function miniDemoSignInAction(): Promise<void> {
  if (!demoSignInAllowed()) throw new Error('Not available');
  const customer = await integrations.bank.verifySsoToken(mintDemoToken());
  if (!customer) throw new Error('Mock SSO failed');
  await startAzaniaSession(customer.customerRef);
  redirect('/azania');
}

export async function miniSignOutAction(): Promise<void> {
  await endAzaniaSession();
  redirect('/azania');
}

/**
 * Buy one product from inside the Azania app. The purchase is the same Pay Later checkout as the website
 * (Azania account number, SMS code, limit, 1/2/3 months, cash for any amount above the limit): this puts the
 * single product in the cart and returns the checkout address (order channel "azania").
 */
export async function miniBuyAction(input: unknown): Promise<ActionResult<{ redirect: string }>> {
  try {
    const ref = await azaniaCustomerRef();
    if (!ref) return { ok: false, error: 'Your Azania session has expired. Close and reopen the shop from the Azania app.', field: 'session' };
    const d = buyZ.parse(input);
    if (!(await payLaterLive(d.brand))) throw new CheckoutError('Shopping this store from the Azania app is not available at the moment. Please check back soon.');
    await limit('azania-mini-buy', 20, 15 * 60, ref);
    await clearCart(d.brand);
    try {
      await addToCart(d.brand, d.productId, 1);
    } catch (e) {
      throw new CheckoutError(e instanceof Error ? e.message : 'This product is no longer available');
    }
    await updateCartSettings(d.brand, { region: d.region });
    return { ok: true, data: { redirect: `/${d.brand}/checkout?method=salary_advance&az=1` } };
  } catch (e) {
    return fail(e);
  }
}

import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Azania Bank: mini app SSO and the direct Azania account payment (mock). Web checkout Pay Later uses the
 * Partner Advance API instead (azania-advance.ts). The live API is not yet available, so the mock adapter
 * implements the same contract with deterministic rules. Swapping to the live adapter is configuration only
 * (AZANIA_ADAPTER=live).
 */
export interface AccountCharge {
  account: string;
  pin: string;
  amount: number;
  reference: string;
}

/** Customer identity the bank returns to the mini app after SSO. */
export interface BankCustomer {
  customerRef: string;
  fullName: string;
  phone: string;
}

export interface AzaniaBank {
  readonly name: string;
  chargeAccount(c: AccountCharge): Promise<{ ok: boolean; reference: string; message: string }>;
  verifySsoToken(token: string): Promise<BankCustomer | null>;
  getCustomer(customerRef: string): Promise<BankCustomer | null>;
}

const MOCK_CUSTOMERS: BankCustomer[] = [
  { customerRef: 'AZ-CUST-0001', fullName: 'Neema Mushi', phone: '+255754000214' },
  { customerRef: 'AZ-CUST-0002', fullName: 'Asha Said', phone: '+255777210554' },
];

function hmac(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

/** Mock SSO tokens: base64url(customerRef.expiryEpoch).signature — what the Azania app would hand the webview. */
export function mintMockSsoToken(customerRef: string, secret: string, ttlSeconds = 900): string {
  const body = Buffer.from(`${customerRef}.${Math.floor(Date.now() / 1000) + ttlSeconds}`).toString('base64url');
  return `${body}.${hmac(secret, body)}`;
}

export class MockAzaniaBank implements AzaniaBank {
  readonly name = 'Azania Bank (mock)';
  constructor(private readonly ssoSecret: string) {}

  /** Mock account debit: any 4-digit PIN except 0000 succeeds. */
  async chargeAccount(c: AccountCharge) {
    const ok = /^\d{4}$/.test(c.pin) && c.pin !== '0000' && c.account.replace(/\D/g, '').length >= 10;
    return { ok, reference: ok ? `AZP-${c.reference}` : '', message: ok ? 'Payment authorised' : 'Payment declined: check the account number and PIN' };
  }

  async verifySsoToken(token: string): Promise<BankCustomer | null> {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = Buffer.from(hmac(this.ssoSecret, body));
    const got = Buffer.from(sig);
    if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
    const [ref, exp] = Buffer.from(body, 'base64url').toString().split('.');
    if (!ref || !exp || Number(exp) * 1000 < Date.now()) return null;
    return MOCK_CUSTOMERS.find((c) => c.customerRef === ref) ?? null;
  }

  async getCustomer(customerRef: string) {
    return MOCK_CUSTOMERS.find((c) => c.customerRef === customerRef) ?? null;
  }
}

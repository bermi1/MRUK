import { z } from 'zod';
import { isLoanTenor, maskAccount, OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS, TOKEN_TTL_SECONDS } from '@bt/core';

/**
 * Azania Bank "Partner Advance API" (Draft 1): check-user → otp-verification → loan-request.
 * Every call is POST JSON with the envelope {header:{spId, spPassword, timestamp}, body, signature:null}.
 * One partner credential (spId MR_UK) serves both brands.
 *
 * Security: spPassword, account numbers, OTPs and verification tokens are NEVER logged; logs carry the
 * masked account (•••• 1234), the operation, the outcome code and the duration only.
 */

// Errors -----------------------------------------------------------------------------------

/** Bank error codes (HTTP 400 {error, errorDescription}) mapped to typed codes, plus transport failures. */
export const AZANIA_BANK_CODES = {
  '100': 'invalid_partner', // invalid spId/spPassword, inactive partner, timestamp outside the 10-minute window
  '1000': 'account_not_active', // account not found or not ACTIVE
  '1001': 'otp_unavailable', // no OTP requested, OTP expired, too many attempts, or amount exceeds limit
  '1002': 'otp_incorrect',
  '1003': 'token_invalid', // verification token invalid, expired or already used
  '999': 'malformed', // malformed amount/tenorMonths or CBS configuration missing
} as const;

export type AzaniaErrorCode = (typeof AZANIA_BANK_CODES)[keyof typeof AZANIA_BANK_CODES] | 'timeout' | 'network' | 'server_error' | 'bad_response' | 'unknown_bank_error';

/** Outcome not knowable from our side: the bank may or may not have acted. Never auto-retry a loan on these. */
const AMBIGUOUS: readonly AzaniaErrorCode[] = ['timeout', 'network', 'server_error', 'bad_response'];

export class AzaniaAdvanceError extends Error {
  constructor(
    public readonly code: AzaniaErrorCode,
    public readonly bankCode?: string,
    public readonly httpStatus?: number,
  ) {
    super(`Azania Partner Advance error: ${code}${bankCode ? ` (${bankCode})` : ''}`);
    this.name = 'AzaniaAdvanceError';
  }
  /** True when the request may have reached the bank and been processed. */
  get ambiguous(): boolean {
    return AMBIGUOUS.includes(this.code);
  }
}

/** Brand check that survives duplicated module copies in bundles (instanceof can fail across chunks). */
export function asAzaniaError(e: unknown): AzaniaAdvanceError | null {
  if (e instanceof AzaniaAdvanceError) return e;
  if (e && typeof e === 'object' && (e as { name?: unknown }).name === 'AzaniaAdvanceError' && typeof (e as { code?: unknown }).code === 'string') {
    const x = e as { code: AzaniaErrorCode; bankCode?: string; httpStatus?: number };
    return new AzaniaAdvanceError(x.code, x.bankCode, x.httpStatus);
  }
  return null;
}

export function mapBankCode(code: string): AzaniaErrorCode {
  return (AZANIA_BANK_CODES as Record<string, AzaniaErrorCode>)[code] ?? 'unknown_bank_error';
}

// Contract ---------------------------------------------------------------------------------

export interface LoanRequest {
  account: string;
  /** Whole TZS. Sent to the bank as a string. */
  amount: number;
  tenorMonths: number;
  token: string;
}

export type LoanResult =
  | { status: 'COMPLETED'; loanId: string; cbsReferenceNumber: string; loanAmount: number; tenorMonths: number; outstandingAmount: number; loanInterest: number }
  | { status: 'FAILED'; reason: string };

export interface AzaniaAdvance {
  readonly name: string;
  readonly live: boolean;
  /** Bank SMSes a 6-digit OTP to the customer's registered phone (valid 5 min, 5 attempts). */
  checkUser(account: string): Promise<{ exists: boolean; otpSent: boolean }>;
  /** Returns a single-use verification token (15 min) and the customer's limit (TZS). */
  verifyOtp(account: string, otp: string): Promise<{ verificationToken: string; limit: number }>;
  requestLoan(r: LoanRequest): Promise<LoanResult>;
}

// Response schemas (zod-validated: anything else is 'bad_response') ------------------------

const num = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)]);
const checkUserZ = z.object({ exists: z.boolean(), otpSent: z.boolean() });
const verifyZ = z.object({ verificationToken: z.string().min(1).max(200), limit: num });
const loanZ = z.discriminatedUnion('transactionStatus', [
  z.object({ transactionStatus: z.literal('COMPLETED'), loanId: z.union([z.string(), z.number()]).transform(String), cbsReferenceNumber: z.union([z.string(), z.number()]).transform(String), loanAmount: num, tenorMonths: num, outstandingAmount: num, loanInterest: num }),
  z.object({ transactionStatus: z.literal('FAILED'), reason: z.string().max(500).default('') }),
]);
const errorZ = z.object({ error: z.union([z.string(), z.number()]).transform(String), errorDescription: z.string().optional() });
const envelopeZ = z.object({ body: z.unknown() });

// HTTP implementation ----------------------------------------------------------------------

/** "yyyy-MM-dd HH:mm:ss" in Africa/Dar_es_Salaam (UTC+3, no daylight saving). */
export function darTimestamp(d = new Date()): string {
  return new Date(d.getTime() + 3 * 3_600_000).toISOString().replace('T', ' ').slice(0, 19);
}

export interface AdvanceLogEntry {
  op: 'check-user' | 'otp-verification' | 'loan-request';
  account: string; // masked
  outcome: string;
  ms: number;
}

export interface HttpAzaniaAdvanceOptions {
  baseUrl: string;
  spId: string;
  spPassword: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  /** Plain http is refused unless this is 'test' or 'development'. */
  nodeEnv?: string;
  log?: (e: AdvanceLogEntry) => void;
  now?: () => Date;
}

const defaultLog = (e: AdvanceLogEntry) => console.info('[azania-advance]', JSON.stringify(e));

export class HttpAzaniaAdvance implements AzaniaAdvance {
  readonly name = 'Azania Bank Partner Advance API';
  readonly live = true;
  private readonly base: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly log: (e: AdvanceLogEntry) => void;
  private readonly now: () => Date;

  constructor(private readonly o: HttpAzaniaAdvanceOptions) {
    const url = new URL(o.baseUrl);
    const devLike = o.nodeEnv === 'test' || o.nodeEnv === 'development';
    if (url.protocol !== 'https:' && !devLike) throw new Error('AZANIA_ADVANCE_BASE_URL must use https');
    if (!o.spId || !o.spPassword) throw new Error('Azania partner credentials are missing');
    this.base = o.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = o.timeoutMs ?? 15_000;
    this.fetchFn = o.fetch ?? fetch;
    this.log = o.log ?? defaultLog;
    this.now = o.now ?? (() => new Date());
  }

  private async call<T>(op: AdvanceLogEntry['op'], account: string, body: Record<string, string>, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
    const started = Date.now();
    const done = (outcome: string) => this.log({ op, account: maskAccount(account), outcome, ms: Date.now() - started });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base}/${op}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ header: { spId: this.o.spId, spPassword: this.o.spPassword, timestamp: darTimestamp(this.now()) }, body, signature: null }),
        signal: ctrl.signal,
        cache: 'no-store',
      });
    } catch (e) {
      const code: AzaniaErrorCode = ctrl.signal.aborted ? 'timeout' : 'network';
      done(code);
      throw new AzaniaAdvanceError(code);
    } finally {
      clearTimeout(timer);
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (res.status === 400) {
      const err = errorZ.safeParse(json);
      const bankCode = err.success ? err.data.error : '';
      const code = err.success ? mapBankCode(bankCode) : 'bad_response';
      done(`${res.status}:${bankCode || code}`);
      throw new AzaniaAdvanceError(code, bankCode || undefined, 400);
    }
    if (res.status >= 500) {
      done(`${res.status}`);
      throw new AzaniaAdvanceError('server_error', undefined, res.status);
    }
    if (res.status !== 200) {
      done(`${res.status}`);
      // 401/403 and the like: treat as a partner credential problem (not ambiguous: nothing was booked).
      throw new AzaniaAdvanceError(res.status === 401 || res.status === 403 ? 'invalid_partner' : 'bad_response', undefined, res.status);
    }
    const env = envelopeZ.safeParse(json);
    const parsed = env.success ? schema.safeParse(env.data.body) : null;
    if (!parsed?.success) {
      done('200:unparseable');
      throw new AzaniaAdvanceError('bad_response', undefined, 200);
    }
    done('200:ok');
    return parsed.data;
  }

  async checkUser(account: string) {
    return this.call('check-user', account, { accountNumber: account }, checkUserZ);
  }

  async verifyOtp(account: string, otp: string) {
    const r = await this.call('otp-verification', account, { accountNumber: account, otp }, verifyZ);
    return { verificationToken: r.verificationToken, limit: r.limit };
  }

  async requestLoan(r: LoanRequest): Promise<LoanResult> {
    const b = await this.call('loan-request', r.account, { accountNumber: r.account, amount: String(Math.round(r.amount)), tenorMonths: String(r.tenorMonths), verificationToken: r.token }, loanZ);
    if (b.transactionStatus === 'FAILED') return { status: 'FAILED', reason: b.reason };
    return { status: 'COMPLETED', loanId: b.loanId, cbsReferenceNumber: b.cbsReferenceNumber, loanAmount: Math.round(b.loanAmount), tenorMonths: Math.round(b.tenorMonths), outstandingAmount: Math.round(b.outstandingAmount), loanInterest: Math.round(b.loanInterest) };
  }
}

// Mock implementation (follows the Draft 1 spec) -------------------------------------------

/**
 * MOCK test accounts. OTP is always 123456.
 * - 0210000581234 limit 150,000 (the spec example)
 * - 0210000999999 limit 2,000,000
 * - 0210000777777 limit 2,000,000, loan-request returns FAILED "Insufficient Balance"
 * - 0210000888888 limit 2,000,000, loan-request times out (outcome unknown)
 * - 0210000000000 inactive → 1000; any other account → 1000
 */
export const MOCK_ADVANCE_ACCOUNTS: Record<string, { limit: number; active: boolean; behaviour?: 'failed' | 'timeout' }> = {
  '0210000581234': { limit: 150_000, active: true },
  '0210000999999': { limit: 2_000_000, active: true },
  '0210000777777': { limit: 2_000_000, active: true, behaviour: 'failed' },
  '0210000888888': { limit: 2_000_000, active: true, behaviour: 'timeout' },
  '0210000000000': { limit: 0, active: false },
};
export const MOCK_ADVANCE_OTP = '123456';
/** MOCK ONLY: flat 5% of the amount per month. Reproduces the spec example (50,000 × 3 months → 7,500). Not Azania's formula. */
export const MOCK_MONTHLY_INTEREST = 0.05;

interface MockState {
  otps: Map<string, { expiresAt: number; attempts: number }>;
  tokens: Map<string, { account: string; limit: number; expiresAt: number; used: boolean }>;
  seq: number;
}

export class MockAzaniaAdvance implements AzaniaAdvance {
  readonly name = 'Azania Bank Partner Advance (mock)';
  readonly live = false;
  constructor(
    private readonly state: MockState = { otps: new Map(), tokens: new Map(), seq: 0 },
    private readonly now: () => number = () => Date.now(),
  ) {}

  private fail(bankCode: keyof typeof AZANIA_BANK_CODES): never {
    throw new AzaniaAdvanceError(mapBankCode(bankCode), bankCode, 400);
  }

  async checkUser(account: string) {
    const a = MOCK_ADVANCE_ACCOUNTS[account];
    if (!a || !a.active) this.fail('1000');
    this.state.otps.set(account, { expiresAt: this.now() + OTP_TTL_SECONDS * 1000, attempts: 0 });
    return { exists: true, otpSent: true };
  }

  async verifyOtp(account: string, otp: string) {
    const a = MOCK_ADVANCE_ACCOUNTS[account];
    if (!a || !a.active) this.fail('1000');
    const o = this.state.otps.get(account);
    if (!o || o.expiresAt < this.now() || o.attempts >= OTP_MAX_ATTEMPTS) this.fail('1001');
    if (otp !== MOCK_ADVANCE_OTP) {
      o.attempts++;
      this.fail('1002');
    }
    this.state.otps.delete(account);
    const token = `MOCK${(++this.state.seq).toString().padStart(4, '0')}${Math.random().toString(36).slice(2, 12).toUpperCase()}`;
    this.state.tokens.set(token, { account, limit: a.limit, expiresAt: this.now() + TOKEN_TTL_SECONDS * 1000, used: false });
    return { verificationToken: token, limit: a.limit };
  }

  async requestLoan(r: LoanRequest): Promise<LoanResult> {
    if (!Number.isInteger(r.amount) || r.amount <= 0 || !isLoanTenor(r.tenorMonths)) this.fail('999');
    const a = MOCK_ADVANCE_ACCOUNTS[r.account];
    if (!a || !a.active) this.fail('1000');
    const t = this.state.tokens.get(r.token);
    if (!t || t.used || t.account !== r.account || t.expiresAt < this.now()) this.fail('1003');
    t.used = true;
    if (r.amount > t.limit) this.fail('1001');
    // MOCK ONLY: a real timeout waits 15 s; the mock fails at once so tests stay fast.
    if (a.behaviour === 'timeout') throw new AzaniaAdvanceError('timeout');
    if (a.behaviour === 'failed') return { status: 'FAILED', reason: 'Insufficient Balance' };
    const interest = Math.round(r.amount * MOCK_MONTHLY_INTEREST * r.tenorMonths);
    const n = ++this.state.seq;
    return { status: 'COMPLETED', loanId: `MOCKLN${String(n).padStart(6, '0')}`, cbsReferenceNumber: `MOCKCBS${Date.now().toString(36).toUpperCase()}${n}`, loanAmount: r.amount, tenorMonths: r.tenorMonths, outstandingAmount: r.amount + interest, loanInterest: interest };
  }
}

/** Live when base URL + partner id + password are all set, otherwise the mock (CLAUDE.md rule 5). */
export function azaniaAdvanceFromEnv(env: Record<string, string | undefined>, opts: { log?: (e: AdvanceLogEntry) => void } = {}): AzaniaAdvance {
  const base = env.AZANIA_ADVANCE_BASE_URL ?? '';
  const id = env.AZANIA_SP_ID ?? '';
  const pw = env.AZANIA_SP_PASSWORD ?? '';
  if (base && id && pw) return new HttpAzaniaAdvance({ baseUrl: base, spId: id, spPassword: pw, nodeEnv: env.NODE_ENV, log: opts.log });
  return new MockAzaniaAdvance();
}

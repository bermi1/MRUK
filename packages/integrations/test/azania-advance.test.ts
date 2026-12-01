import { describe, expect, it, vi } from 'vitest';
import { AzaniaAdvanceError, azaniaAdvanceFromEnv, darTimestamp, HttpAzaniaAdvance, mapBankCode, MockAzaniaAdvance, type AdvanceLogEntry } from '../src';

const ok = (body: unknown, status = 200) => new Response(JSON.stringify({ header: { spId: 'MR_UK' }, body, signature: null }), { status });
const raw = (json: unknown, status: number) => new Response(JSON.stringify(json), { status });

function client(f: (url: string, init: RequestInit) => Promise<Response>, extra: Partial<ConstructorParameters<typeof HttpAzaniaAdvance>[0]> = {}) {
  const logs: AdvanceLogEntry[] = [];
  const c = new HttpAzaniaAdvance({ baseUrl: 'https://bank.example/partner-advance/', spId: 'MR_UK', spPassword: 's3cret-pw', fetch: f as typeof fetch, log: (e) => logs.push(e), now: () => new Date('2026-12-01T09:00:00Z'), ...extra });
  return { c, logs };
}

describe('HttpAzaniaAdvance', () => {
  it('sends the envelope and parses check-user', async () => {
    const f = vi.fn(async () => ok({ exists: true, otpSent: true }));
    const { c, logs } = client(f);
    await expect(c.checkUser('0210000581234')).resolves.toEqual({ exists: true, otpSent: true });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://bank.example/partner-advance/check-user');
    expect(JSON.parse(String(init.body))).toEqual({ header: { spId: 'MR_UK', spPassword: 's3cret-pw', timestamp: '2026-12-01 12:00:00' }, body: { accountNumber: '0210000581234' }, signature: null });
    // Logs never carry the password, the account or the OTP.
    expect(JSON.stringify(logs)).not.toMatch(/s3cret|0210000581234/);
    expect(logs[0]).toMatchObject({ op: 'check-user', account: '•••• 1234', outcome: '200:ok' });
  });

  it('sends amount and tenor as strings and parses a completed loan', async () => {
    const f = vi.fn(async () => ok({ loanId: 'L1', cbsReferenceNumber: 'CBS1', transactionStatus: 'COMPLETED', loanAmount: 50000.0, tenorMonths: 3, outstandingAmount: 57500.0, loanInterest: 7500.0 }));
    const { c } = client(f);
    await expect(c.requestLoan({ account: '0210000581234', amount: 50000, tenorMonths: 3, token: 'T' })).resolves.toEqual({ status: 'COMPLETED', loanId: 'L1', cbsReferenceNumber: 'CBS1', loanAmount: 50000, tenorMonths: 3, outstandingAmount: 57500, loanInterest: 7500 });
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).body).toEqual({ accountNumber: '0210000581234', amount: '50000', tenorMonths: '3', verificationToken: 'T' });
  });

  it('parses a failed loan and the OTP verification', async () => {
    const { c } = client(async (u) => (u.endsWith('loan-request') ? ok({ transactionStatus: 'FAILED', reason: 'Insufficient Balance' }) : ok({ verificationToken: 'ABCD1234567890', limit: 150000.0 })));
    await expect(c.requestLoan({ account: '0210000581234', amount: 1, tenorMonths: 1, token: 'T' })).resolves.toEqual({ status: 'FAILED', reason: 'Insufficient Balance' });
    await expect(c.verifyOtp('0210000581234', '123456')).resolves.toEqual({ verificationToken: 'ABCD1234567890', limit: 150000 });
  });

  it('maps bank error codes', async () => {
    for (const [code, typed] of [['100', 'invalid_partner'], ['1000', 'account_not_active'], ['1001', 'otp_unavailable'], ['1002', 'otp_incorrect'], ['1003', 'token_invalid'], ['999', 'malformed'], ['42', 'unknown_bank_error']]) {
      const { c } = client(async () => raw({ error: code, errorDescription: 'x' }, 400));
      const e = (await c.checkUser('0210000581234').catch((x) => x)) as AzaniaAdvanceError;
      expect(e).toBeInstanceOf(AzaniaAdvanceError);
      expect(e.code).toBe(typed);
      expect(e.ambiguous).toBe(false);
    }
    expect(mapBankCode('1002')).toBe('otp_incorrect');
  });

  it('treats 5xx, unparseable bodies, network errors and timeouts as ambiguous', async () => {
    const cases: [() => Promise<Response>, string][] = [
      [async () => raw({}, 502), 'server_error'],
      [async () => new Response('<html>', { status: 200 }), 'bad_response'],
      [async () => ok({ transactionStatus: 'MAYBE' }), 'bad_response'],
      [async () => raw('nope', 400), 'bad_response'],
      [async () => Promise.reject(new TypeError('fetch failed')), 'network'],
    ];
    for (const [f, code] of cases) {
      const { c } = client(f);
      const e = (await c.requestLoan({ account: '0210000581234', amount: 1, tenorMonths: 1, token: 'T' }).catch((x) => x)) as AzaniaAdvanceError;
      expect(e.code).toBe(code);
      if (code !== 'bad_response' || f !== cases[3]![0]) expect(e.ambiguous).toBe(true);
    }
    const slow = client((_u, init) => new Promise((_r, rej) => init.signal!.addEventListener('abort', () => rej(new Error('aborted')))), { timeoutMs: 20 });
    await expect(slow.c.checkUser('0210000581234')).rejects.toMatchObject({ code: 'timeout' });
    const forbidden = client(async () => raw({}, 403));
    await expect(forbidden.c.checkUser('0210000581234')).rejects.toMatchObject({ code: 'invalid_partner' });
  });

  it('requires https outside test/development and credentials', () => {
    expect(() => new HttpAzaniaAdvance({ baseUrl: 'http://bank.example', spId: 'a', spPassword: 'b', nodeEnv: 'production' })).toThrow(/https/);
    expect(() => new HttpAzaniaAdvance({ baseUrl: 'http://localhost:9', spId: 'a', spPassword: 'b', nodeEnv: 'test' })).not.toThrow();
    expect(() => new HttpAzaniaAdvance({ baseUrl: 'https://bank.example', spId: '', spPassword: 'b' })).toThrow(/credentials/);
  });

  it('formats the timestamp in Dar es Salaam time', () => {
    expect(darTimestamp(new Date('2026-12-31T22:30:05Z'))).toBe('2027-01-01 01:30:05');
  });
});

describe('MockAzaniaAdvance', () => {
  it('follows the spec: check-user → OTP → loan, single-use token', async () => {
    const m = new MockAzaniaAdvance();
    await expect(m.checkUser('0210000581234')).resolves.toEqual({ exists: true, otpSent: true });
    const v = await m.verifyOtp('0210000581234', '123456');
    expect(v.limit).toBe(150_000);
    const r = await m.requestLoan({ account: '0210000581234', amount: 50_000, tenorMonths: 3, token: v.verificationToken });
    expect(r).toMatchObject({ status: 'COMPLETED', loanAmount: 50_000, loanInterest: 7_500, outstandingAmount: 57_500 });
    await expect(m.requestLoan({ account: '0210000581234', amount: 50_000, tenorMonths: 3, token: v.verificationToken })).rejects.toMatchObject({ code: 'token_invalid', bankCode: '1003' });
  });

  it('rejects inactive and unknown accounts, wrong and exhausted OTPs', async () => {
    let t = 0;
    const m = new MockAzaniaAdvance(undefined, () => t);
    await expect(m.checkUser('0210000000000')).rejects.toMatchObject({ code: 'account_not_active' });
    await expect(m.checkUser('0219999999999')).rejects.toMatchObject({ code: 'account_not_active' });
    await expect(m.verifyOtp('0210000999999', '123456')).rejects.toMatchObject({ code: 'otp_unavailable' });
    await m.checkUser('0210000999999');
    for (let i = 0; i < 5; i++) await expect(m.verifyOtp('0210000999999', '000000')).rejects.toMatchObject({ code: 'otp_incorrect' });
    await expect(m.verifyOtp('0210000999999', '123456')).rejects.toMatchObject({ code: 'otp_unavailable' });
    await m.checkUser('0210000999999');
    t += 5 * 60_000 + 1;
    await expect(m.verifyOtp('0210000999999', '123456')).rejects.toMatchObject({ code: 'otp_unavailable' });
  });

  it('enforces limit, tenor, token expiry and the special accounts', async () => {
    let t = 0;
    const m = new MockAzaniaAdvance(undefined, () => t);
    const token = async (acc: string) => {
      await m.checkUser(acc);
      return (await m.verifyOtp(acc, '123456')).verificationToken;
    };
    await expect(m.requestLoan({ account: '0210000581234', amount: 150_001, tenorMonths: 1, token: await token('0210000581234') })).rejects.toMatchObject({ code: 'otp_unavailable' });
    await expect(m.requestLoan({ account: '0210000581234', amount: 1000, tenorMonths: 6, token: 'x' })).rejects.toMatchObject({ code: 'malformed' });
    await expect(m.requestLoan({ account: '0210000999999', amount: 1000, tenorMonths: 1, token: await token('0210000581234') })).rejects.toMatchObject({ code: 'token_invalid' });
    const late = await token('0210000999999');
    t += 15 * 60_000 + 1;
    await expect(m.requestLoan({ account: '0210000999999', amount: 1000, tenorMonths: 1, token: late })).rejects.toMatchObject({ code: 'token_invalid' });
    await expect(m.requestLoan({ account: '0210000777777', amount: 1000, tenorMonths: 2, token: await token('0210000777777') })).resolves.toEqual({ status: 'FAILED', reason: 'Insufficient Balance' });
    const e = (await m.requestLoan({ account: '0210000888888', amount: 1000, tenorMonths: 2, token: await token('0210000888888') }).catch((x) => x)) as AzaniaAdvanceError;
    expect(e.code).toBe('timeout');
    expect(e.ambiguous).toBe(true);
  });

  it('is chosen unless all live settings are present', () => {
    expect(azaniaAdvanceFromEnv({}).live).toBe(false);
    expect(azaniaAdvanceFromEnv({ AZANIA_ADVANCE_BASE_URL: 'https://b.example', AZANIA_SP_ID: 'MR_UK' }).live).toBe(false);
    expect(azaniaAdvanceFromEnv({ AZANIA_ADVANCE_BASE_URL: 'https://b.example', AZANIA_SP_ID: 'MR_UK', AZANIA_SP_PASSWORD: 'x' }).live).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { SmsError, TextifySms } from '../src';

const cfg = { url: '', key: 'txf_test', sender: 'MRUK' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const two = [
  { to: '+255754000214', text: 'Heri ya Krismasi' },
  { to: '+255754000215', text: 'Heri ya Krismasi' },
];

describe('TextifySms', () => {
  it('sends all messages in one request with the sender name and key', async () => {
    const f = vi.fn(async (_u: unknown, _i?: RequestInit) => reply(201, { success: true, data: { messages: [{ id: 'a' }, { id: 'b' }] } }));
    const sms = new TextifySms(cfg, f as unknown as typeof fetch);
    expect(sms.live).toBe(true);
    expect(await sms.sendMany(two, { sender: 'Skywood' })).toEqual({ ids: ['a', 'b'] });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('https://portal.textify.africa/api/v1/messages');
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer txf_test');
    expect(JSON.parse(init!.body as string)).toEqual({ sender_name: 'Skywood', is_scheduled: false, messages: [{ receiver: '255754000214', content: 'Heri ya Krismasi' }, { receiver: '255754000215', content: 'Heri ya Krismasi' }] });
  });
  it('repeats an unanswered request once with the same idempotency key', async () => {
    const f = vi.fn(async (_u: unknown, _i?: RequestInit) => reply(201, { success: true, data: { messages: [{ id: 'a' }] } }));
    f.mockRejectedValueOnce(new Error('timeout'));
    await new TextifySms(cfg, f as unknown as typeof fetch).send('+255754000214', 'x');
    const keys = f.mock.calls.map((c) => (c[1]!.headers as Record<string, string>)['Idempotency-Key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
  });
  it('says whether the account, the message or the connection is the problem', async () => {
    const kind = async (f: () => Promise<Response>) => new TextifySms(cfg, f as unknown as typeof fetch).sendMany(two).catch((e: SmsError) => e.kind);
    expect(await kind(async () => reply(400, { success: false, error: 'creation_error', message: 'insufficient balance' }))).toBe('account');
    expect(await kind(async () => reply(401, { success: false, error: 'invalid_token' }))).toBe('account');
    expect(await kind(async () => reply(400, { success: false, error: 'validation_error' }))).toBe('message');
    expect(await kind(async () => reply(502, 'bad gateway'))).toBe('unknown');
  });
  it('is not live without a key and never calls out', async () => {
    const f = vi.fn();
    const sms = new TextifySms({ ...cfg, key: '' }, f as unknown as typeof fetch);
    expect(sms.live).toBe(false);
    await expect(sms.send('+255754000214', 'x')).rejects.toThrow('key is missing');
    expect(await sms.balance()).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it('reads the SMS credit left', async () => {
    const f = async () => reply(200, { success: true, data: { sms_balance: 8420 } });
    expect(await new TextifySms(cfg, f as unknown as typeof fetch).balance()).toBe(8420);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildList,
  composeMessage,
  csvRows,
  describeAudience,
  describeWindow,
  detectColumns,
  inSendWindow,
  nextWindowStart,
  normalizeTzPhone,
  parseCsv,
  parsePasted,
  parseSendWindow,
  phoneProblem,
  smsSegments,
  validSenderId,
} from '../src';

describe('Tanzanian phone normaliser', () => {
  it.each([
    ['0754 000 214', '+255754000214'],
    ['0654000214', '+255654000214'],
    ['255754000214', '+255754000214'],
    ['+255 754-000-214', '+255754000214'],
    ['00255754000214', '+255754000214'],
    ['754000214', '+255754000214'],
  ])('%s → %s', (input, out) => expect(normalizeTzPhone(input)).toBe(out));

  it.each([
    ['', 'Empty'],
    ['0754 000', 'Too short'],
    ['07540002145', 'Too long'],
    ['0222 123 456', 'Not a Tanzanian mobile number (+255 6… or 7…)'],
    ['2.55754E+11', 'Rounded by Excel (format the column as text)'],
    ['call me', 'Contains letters'],
  ])('rejects %j with a reason', (input, reason) => expect(phoneProblem(input)).toBe(reason));
});

describe('pasted numbers', () => {
  it('splits by line, comma and semicolon; validates, de-duplicates and reports line numbers', () => {
    const rows = parsePasted('0754000111, 0754000112\n+255754000111\n\nabc;0654000113\n12345');
    expect(rows).toHaveLength(6);
    const r = buildList(rows);
    expect(r.valid.map((v) => v.phone)).toEqual(['+255754000111', '+255754000112', '+255654000113']);
    expect(r.duplicates).toBe(1);
    expect(r.invalidCount).toBe(2);
    expect(r.invalid).toEqual([
      { line: 4, value: 'abc', reason: 'Contains letters' },
      { line: 5, value: '12345', reason: 'Too short' },
    ]);
  });
});

describe('CSV parsing', () => {
  it('reads quoted fields, escaped quotes, CRLF and a BOM', () => {
    expect(parseCsv('\uFEFFname,phone\r\n"Doe, ""JJ""",0754000111\r\n\r\nAsha,0754000112')).toEqual([
      ['name', 'phone'],
      ['Doe, "JJ"', '0754000111'],
      ['Asha', '0754000112'],
    ]);
  });

  it('detects ; and tab delimiters', () => {
    expect(parseCsv('Jina;Simu\nAsha;0754000112')[1]).toEqual(['Asha', '0754000112']);
    expect(parseCsv('a\tb\n1\t2')[1]).toEqual(['1', '2']);
  });

  it('finds the phone and name columns from the header', () => {
    const rows = parseCsv('Full name,Mobile,City\nAsha M,0754000111,Arusha\nJuma,0754000112,Moshi');
    const c = detectColumns(rows);
    expect(c).toMatchObject({ hasHeader: true, phoneCol: 1, nameCol: 0 });
    const r = buildList(csvRows(rows, { hasHeader: true, phoneCol: 1, nameCol: 0 }));
    expect(r.valid).toEqual([
      { phone: '+255754000111', name: 'Asha M' },
      { phone: '+255754000112', name: 'Juma' },
    ]);
  });

  it('finds the phone column from the data when there is no header', () => {
    const rows = parseCsv('Asha,0754000111\nJuma,0754000112');
    expect(detectColumns(rows)).toMatchObject({ hasHeader: false, phoneCol: 1, nameCol: null, headers: ['Column 1', 'Column 2'] });
    expect(csvRows(rows, { hasHeader: false, phoneCol: 1, nameCol: null })[0]).toEqual({ line: 1, phone: '0754000111', name: '' });
  });

  it('asks the user when two columns look like phone numbers', () => {
    const c = detectColumns(parseCsv('name,phone,alt phone\nA,0754000111,0654000111\nB,0754000112,0654000112'));
    expect(c.phoneCol).toBeNull();
    expect(c.candidates).toEqual([1, 2]);
  });

  it('spreadsheet row numbers in invalid rows count the header', () => {
    const rows = parseCsv('phone\n0754000111\nnope');
    const r = buildList(csvRows(rows, { hasHeader: true, phoneCol: 0, nameCol: null }));
    expect(r.invalid[0]).toMatchObject({ line: 3, value: 'nope' });
  });
});

describe('segment counter with the opt-out line', () => {
  it('GSM-7 vs Unicode', () => {
    expect(smsSegments('a'.repeat(160)).segments).toBe(1);
    expect(smsSegments('a'.repeat(161)).segments).toBe(2);
    expect(smsSegments('a'.repeat(306))).toMatchObject({ segments: 2, perSegment: 153, remaining: 0 });
    expect(smsSegments('Habari 😊')).toMatchObject({ encoding: 'unicode', perSegment: 70 });
    expect(smsSegments('€')).toMatchObject({ encoding: 'gsm', chars: 2 });
  });

  it('every bulk SMS ends with the opt-out line', () => {
    const t = composeMessage('sms', 'Mr UK', 'Hi Asha, new fridges in store.', 'https://x.tz/u');
    expect(t).toBe('Mr UK: Hi Asha, new fridges in store.\nReply STOP to opt out or visit https://x.tz/u');
  });
});

describe('sending window (EAT)', () => {
  const w = parseSendWindow('08-20');
  it('parses and describes', () => {
    expect(w).toEqual({ startHour: 8, endHour: 20 });
    expect(parseSendWindow('off')).toBeNull();
    expect(parseSendWindow('garbage')).toEqual({ startHour: 8, endHour: 20 });
    expect(describeWindow(w)).toBe('08:00–20:00 EAT');
  });
  it('is inside 08:00–19:59 EAT and moves to the next 08:00 outside', () => {
    expect(inSendWindow(new Date('2026-12-17T05:00:00Z'), w)).toBe(true); // 08:00 EAT
    expect(inSendWindow(new Date('2026-12-17T17:00:00Z'), w)).toBe(false); // 20:00 EAT
    expect(nextWindowStart(new Date('2026-12-17T18:30:00Z'), w).toISOString()).toBe('2026-12-18T05:00:00.000Z');
    expect(nextWindowStart(new Date('2026-12-17T01:00:00Z'), w).toISOString()).toBe('2026-12-17T05:00:00.000Z'); // 04:00 EAT
    expect(nextWindowStart(new Date('2026-12-17T22:00:00Z'), w).toISOString()).toBe('2026-12-18T05:00:00.000Z'); // 01:00 EAT next day
  });
});

describe('misc', () => {
  it('sender IDs and audience label', () => {
    expect(validSenderId('MRUK')).toBe(true);
    expect(validSenderId('Skywood')).toBe(true);
    expect(validSenderId('TooLongSender1')).toBe(false);
    expect(describeAudience({ type: 'upload', filters: {}, list: { id: 'x', count: 1200, source: 'csv', fileName: 'xmas.csv' } })).toBe('Uploaded numbers (CSV xmas.csv, 1,200)');
  });
});

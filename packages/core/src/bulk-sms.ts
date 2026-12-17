/**
 * Bulk SMS to an uploaded list (pasted numbers or a CSV): pure parsing, validation and
 * sending-window rules. No I/O; apps/web/src/server/sms-lists.ts does the database work.
 */
import { normalizeTzPhone } from './phone';

export const BULK_SMS_LIMITS = {
  /** CSV upload: at most 2 MB and 20,000 data rows. */
  maxBytes: 2 * 1024 * 1024,
  maxRows: 20_000,
  /** Invalid rows returned to the preview (the counts are always complete). */
  maxInvalidShown: 50,
} as const;

export interface ListRow {
  /** 1-based line (paste) or row (CSV, header = row 1) number, for the preview. */
  line: number;
  phone: string;
  name?: string;
}

export interface InvalidRow {
  line: number;
  value: string;
  reason: string;
}

export interface ListResult {
  valid: { phone: string; name: string }[];
  invalid: InvalidRow[];
  invalidCount: number;
  duplicates: number;
}

/** Why a value is not a Tanzanian mobile number (null when it is valid). */
export function phoneProblem(raw: string): string | null {
  const v = raw.trim();
  if (!v) return 'Empty';
  if (/\d[.,]\d+e\+?\d+/i.test(v)) return 'Rounded by Excel (format the column as text)';
  if (/[a-z]/i.test(v.replace(/^tel:/i, ''))) return 'Contains letters';
  if (normalizeTzPhone(v)) return null;
  const d = v.replace(/\D/g, '');
  if (d.startsWith('255') ? d.length < 12 : d.startsWith('0') ? d.length < 10 : d.length < 9) return 'Too short';
  if (d.startsWith('255') ? d.length > 12 : d.startsWith('0') ? d.length > 10 : d.length > 9) return 'Too long';
  return 'Not a Tanzanian mobile number (+255 6… or 7…)';
}

/** Normalise, validate and de-duplicate rows. Names are trimmed to 60 characters. */
export function buildList(rows: ListRow[]): ListResult {
  const seen = new Set<string>();
  const valid: ListResult['valid'] = [];
  const invalid: InvalidRow[] = [];
  let invalidCount = 0;
  let duplicates = 0;
  for (const r of rows) {
    const problem = phoneProblem(r.phone);
    const phone = problem ? null : normalizeTzPhone(r.phone);
    if (!phone) {
      invalidCount++;
      if (invalid.length < BULK_SMS_LIMITS.maxInvalidShown) invalid.push({ line: r.line, value: r.phone.trim().slice(0, 40), reason: problem ?? 'Invalid' });
      continue;
    }
    if (seen.has(phone)) {
      duplicates++;
      continue;
    }
    seen.add(phone);
    valid.push({ phone, name: (r.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) });
  }
  return { valid, invalid, invalidCount, duplicates };
}

/** Pasted numbers: one per line, or separated by commas / semicolons. Blank entries are skipped. */
export function parsePasted(text: string): ListRow[] {
  const out: ListRow[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const part of line.split(/[,;\t]/)) if (part.trim()) out.push({ line: i + 1, phone: part });
  });
  return out;
}

/** Minimal RFC 4180 CSV reader: quoted fields, "" escapes, CRLF/LF, delimiter , ; or tab (detected from the first line). */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const counts = { ',': 0, ';': 0, '\t': 0 } as Record<string, number>;
  let q = false;
  for (const ch of firstLine) {
    if (ch === '"') q = !q;
    else if (!q && ch in counts) counts[ch]!++;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]!;
  const delim = best[1] > 0 ? best[0] : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQ = false;
      } else field += ch;
    } else if (ch === '"' && field === '') inQ = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const PHONE_HEADER = /(phone|mobile|msisdn|number|^tel|telephone|cell|simu|namba|whatsapp)/i;
const NAME_HEADER = /^(name|full ?name|first ?name|customer|customer ?name|jina)$/i;

export interface CsvColumns {
  hasHeader: boolean;
  /** Header labels (or "Column 1", "Column 2"… when there is no header row). */
  headers: string[];
  phoneCol: number | null;
  nameCol: number | null;
  /** Columns that could be the phone column; more than one = ask the user. */
  candidates: number[];
}

function phoneShare(rows: string[][], col: number): number {
  const sample = rows.slice(0, 50);
  if (!sample.length) return 0;
  return sample.filter((r) => normalizeTzPhone(r[col] ?? '')).length / sample.length;
}

/** Find the header row and the phone / name columns. */
export function detectColumns(rows: string[][]): CsvColumns {
  const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const first = rows[0] ?? [];
  const labels = first.map((c) => c.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' '));
  const headerPhones = labels.map((l, i) => (PHONE_HEADER.test(l) ? i : -1)).filter((i) => i >= 0);
  const hasHeader = headerPhones.length > 0 || (first.length > 0 && first.every((c) => !normalizeTzPhone(c)) && rows.length > 1 && first.some((c) => /[a-z]/i.test(c)));
  const data = hasHeader ? rows.slice(1) : rows;
  const headers = Array.from({ length: width }, (_, i) => (hasHeader && labels[i] ? labels[i]! : `Column ${i + 1}`));
  const byData = Array.from({ length: width }, (_, i) => i).filter((i) => phoneShare(data, i) >= 0.5);
  let candidates: number[];
  if (headerPhones.length === 1) candidates = headerPhones;
  else if (headerPhones.length > 1) {
    const both = headerPhones.filter((i) => byData.includes(i));
    candidates = both.length ? both : headerPhones;
  } else candidates = byData;
  const phoneCol = candidates.length === 1 ? candidates[0]! : null;
  const nameIdx = hasHeader ? labels.findIndex((l) => NAME_HEADER.test(l)) : -1;
  return { hasHeader, headers, phoneCol, nameCol: nameIdx >= 0 && nameIdx !== phoneCol ? nameIdx : null, candidates: candidates.length ? candidates : Array.from({ length: width }, (_, i) => i) };
}

/** Rows of a parsed CSV as list rows (header row skipped; line = spreadsheet row number). */
export function csvRows(rows: string[][], cols: { hasHeader: boolean; phoneCol: number; nameCol: number | null }): ListRow[] {
  const start = cols.hasHeader ? 1 : 0;
  return rows.slice(start).map((r, i) => ({ line: i + start + 1, phone: r[cols.phoneCol] ?? '', name: cols.nameCol === null ? '' : (r[cols.nameCol] ?? '') }));
}

// Sending window --------------------------------------------------------------------------------

/** DEFAULT (awaiting client confirmation): bulk SMS to uploaded lists go out 08:00–20:00 East Africa Time. */
export const SEND_WINDOW_DEFAULT = { startHour: 8, endHour: 20 } as const;
export type SendWindow = { startHour: number; endHour: number } | null;

/** "08-20" → window; "off" / "" → null (no window). Invalid values fall back to the default. */
export function parseSendWindow(v: string | undefined | null): SendWindow {
  const s = (v ?? '').trim().toLowerCase();
  if (s === 'off' || s === 'none' || s === '0-24' || s === '00-24') return null;
  const m = /^(\d{1,2})(?::00)?\s*-\s*(\d{1,2})(?::00)?$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 0 && b <= 24 && a < b) return { startHour: a, endHour: b };
  }
  return { ...SEND_WINDOW_DEFAULT };
}

const EAT_MS = 3 * 3_600_000;

export function inSendWindow(now: Date, w: SendWindow): boolean {
  if (!w) return true;
  const h = new Date(now.getTime() + EAT_MS).getUTCHours();
  return h >= w.startHour && h < w.endHour;
}

/** Next start of the window (EAT) at or after `now`; `now` itself when inside the window. */
export function nextWindowStart(now: Date, w: SendWindow): Date {
  if (!w || inSendWindow(now, w)) return now;
  const eat = new Date(now.getTime() + EAT_MS);
  const start = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), eat.getUTCDate(), w.startHour) - EAT_MS;
  return new Date(eat.getUTCHours() < w.startHour ? start : start + 86_400_000);
}

export function describeWindow(w: SendWindow): string {
  if (!w) return 'any time';
  const p = (n: number) => `${String(n).padStart(2, '0')}:00`;
  return `${p(w.startHour)}–${p(w.endHour)} EAT`;
}

/** SMS sender ID rules (alphanumeric, 3–11 characters). */
export function validSenderId(s: string | null | undefined): boolean {
  return !!s && /^[A-Za-z0-9 ]{3,11}$/.test(s) && /[A-Za-z]/.test(s);
}

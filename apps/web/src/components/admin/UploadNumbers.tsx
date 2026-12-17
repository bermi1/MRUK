'use client';
import { useState, useTransition } from 'react';
import { previewSmsListAction, type SmsListPreview } from '@/app/actions/marketing-admin';

/** Campaign builder › Audience › Upload numbers: paste or CSV, server-side check, preview, consent. */
export function UploadNumbers({
  brand,
  brandName,
  preview,
  onPreview,
  consent,
  onConsent,
}: {
  brand: 'mruk' | 'skywood';
  brandName: string;
  preview: SmsListPreview | null;
  onPreview: (p: SmsListPreview | null) => void;
  consent: boolean;
  onConsent: (v: boolean) => void;
}) {
  const [source, setSource] = useState<'paste' | 'csv'>('paste');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();

  function check(opts: { file?: File | null; phoneCol?: number | null; nameCol?: number | null } = {}) {
    setErr('');
    const fd = new FormData();
    fd.set('brand', brand);
    fd.set('source', source);
    if (source === 'paste') fd.set('text', text);
    else {
      const f = opts.file !== undefined ? opts.file : file;
      if (!f) return;
      fd.set('file', f);
      if (opts.phoneCol !== undefined && opts.phoneCol !== null) fd.set('phoneCol', String(opts.phoneCol));
      if (opts.nameCol !== undefined) fd.set('nameCol', String(opts.nameCol ?? -1));
    }
    onConsent(false);
    start(async () => {
      const r = await previewSmsListAction(fd);
      if (!r.ok || !r.data) {
        onPreview(null);
        return setErr(r.ok ? 'Could not read the numbers' : r.error);
      }
      onPreview(r.data);
    });
  }

  const cols = preview?.source === 'csv' ? preview.columns : undefined;

  return (
    <fieldset style={{ border: '1px solid #ECEEF4', borderRadius: 12, padding: 12 }} data-testid="upload-numbers">
      <legend className="ad-muted" style={{ fontSize: 12, padding: '0 4px' }}>
        Upload numbers (SMS only)
      </legend>
      <div className="ad-row" style={{ flexWrap: 'wrap', gap: 14 }}>
        <label className="ad-check">
          <input type="radio" name="upload-source" checked={source === 'paste'} onChange={() => (setSource('paste'), onPreview(null))} /> Paste numbers
        </label>
        <label className="ad-check">
          <input type="radio" name="upload-source" checked={source === 'csv'} onChange={() => (setSource('csv'), onPreview(null))} /> Upload a CSV file
        </label>
      </div>

      {source === 'paste' ? (
        <div className="ad-stack" style={{ marginTop: 10, gap: 8 }}>
          <label className="ad-field">
            Numbers (one per line, or separated by commas)
            <textarea aria-label="Numbers" value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={'0754 000 111\n+255 654 000 112, 255754000113'} />
          </label>
          <div>
            <button type="button" className="ad-btn line" disabled={pending || !text.trim()} onClick={() => check()}>
              {pending ? 'Checking…' : 'Check numbers'}
            </button>
          </div>
        </div>
      ) : (
        <div className="ad-stack" style={{ marginTop: 10, gap: 8 }}>
          <label className="ad-field">
            CSV file (.csv, up to 2 MB and 20,000 rows; a phone column, optional name column)
            <input
              type="file"
              aria-label="CSV file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                onPreview(null);
                if (f) check({ file: f });
              }}
            />
          </label>
          {cols && (
            <div className="ad-form three">
              <label className="ad-field">
                Phone column
                <select aria-label="Phone column" value={cols.phoneCol ?? ''} onChange={(e) => check({ phoneCol: Number(e.target.value), nameCol: cols.nameCol })}>
                  {cols.phoneCol === null && <option value="">Choose…</option>}
                  {cols.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ad-field">
                Name column (for {'{name}'})
                <select aria-label="Name column" value={cols.nameCol ?? -1} disabled={cols.phoneCol === null} onChange={(e) => check({ phoneCol: cols.phoneCol, nameCol: Number(e.target.value) })}>
                  <option value={-1}>None</option>
                  {cols.headers.map((h, i) =>
                    i === cols.phoneCol ? null : (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
          )}
          {cols?.ask && cols.phoneCol === null && <p className="ad-msg err">More than one column could hold the phone numbers. Choose the phone column.</p>}
          {pending && <span className="ad-muted2">Checking the file…</span>}
        </div>
      )}

      {err && (
        <p role="alert" className="ad-msg err" style={{ marginTop: 8 }}>
          {err}
        </p>
      )}

      {preview && (preview.source === 'paste' || preview.columns?.phoneCol !== null) && (
        <div data-testid="upload-preview" role="status" style={{ marginTop: 10, fontSize: 13.5, borderRadius: 12, padding: '10px 12px', background: '#EEF1FA', color: '#12164A' }}>
          <b>{preview.valid.toLocaleString('en-US')}</b> valid number{preview.valid === 1 ? '' : 's'} · {preview.invalidCount} invalid · {preview.duplicates} duplicate{preview.duplicates === 1 ? '' : 's'} removed · {preview.optedOut} opted out (excluded)
          {preview.source === 'csv' && preview.fileName && <span className="ad-muted2"> · {preview.fileName}</span>}
          {preview.invalid.length > 0 && (
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: 'pointer' }}>Show invalid rows</summary>
              <table className="ad-table" style={{ marginTop: 6 }}>
                <thead>
                  <tr>
                    <th>{preview.source === 'csv' ? 'Row' : 'Line'}</th>
                    <th>Value</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.invalid.map((r, i) => (
                    <tr key={i}>
                      <td>{r.line}</td>
                      <td className="mono">{r.value || '—'}</td>
                      <td>{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.invalidCount > preview.invalid.length && <p className="ad-muted2">First {preview.invalid.length} of {preview.invalidCount} shown.</p>}
            </details>
          )}
        </div>
      )}

      {preview?.listId && (
        <label className="ad-check" style={{ marginTop: 10, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} /> I confirm these people agreed to receive marketing SMS from {brandName}
        </label>
      )}
      <p className="ad-muted2" style={{ fontSize: 12, marginTop: 8 }}>
        Numbers are checked on the server and kept only for this campaign (not added to subscribers). People who opted out are always excluded. The file itself is not stored.
      </p>
    </fieldset>
  );
}

'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { continueCampaignAction } from '@/app/actions/marketing-admin';

/**
 * Large campaigns send in runs of up to 1,000 messages (gateway throttling and serverless limits).
 * While this page is open, staff can keep it going batch by batch; the daily job also resumes it.
 */
export function ContinueSending({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function go() {
    setBusy(true);
    setNote('');
    for (let i = 0; i < 40; i++) {
      const r = await continueCampaignAction(id);
      if (!r.ok) {
        setNote(r.error);
        break;
      }
      setNote(`${r.data!.sent.toLocaleString('en-US')} of ${r.data!.targeted.toLocaleString('en-US')} sent${r.data!.failed ? `, ${r.data!.failed} failed` : ''}`);
      router.refresh();
      if (r.data!.done) break;
    }
    setBusy(false);
    router.refresh();
  }
  return (
    <span className="ad-row" style={{ gap: 8 }}>
      <button type="button" className="ad-btn" disabled={busy} onClick={go}>
        {busy ? 'Sending in batches…' : 'Keep sending'}
      </button>
      {note && (
        <span role="status" className="ad-muted2" style={{ fontSize: 12.5 }}>
          {note}
        </span>
      )}
    </span>
  );
}

'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createInviteAction } from '@/app/actions/admin';

/** Admin › Settings: create a single-use join link and copy it (the link is shown once; only its hash is stored). */
export function InviteForm({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  return (
    <div className="ad-stack s8">
      <form
        aria-label="Invite by link"
        className="ad-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fd = new FormData(form);
          start(async () => {
            const r = await createInviteAction(fd);
            if (r.ok) {
              setMsg({ ok: true, text: r.data?.message ?? 'Invite created' });
              setLink(r.data?.link ?? '');
              setCopied(false);
              form.reset();
              router.refresh();
            } else {
              setMsg({ ok: false, text: r.error });
              setLink('');
            }
          });
        }}
      >
        {children}
        <div style={{ gridColumn: '1 / -1' }}>
          <button type="submit" className="ad-btn" disabled={pending} aria-busy={pending}>
            {pending ? 'Creating…' : 'Create invite link'}
          </button>
        </div>
      </form>
      {msg && (
        <div className={msg.ok ? 'ad-muted2' : 'ad-alert'} role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13 }}>
          {msg.text}
        </div>
      )}
      {link && (
        <div className="ad-row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <input className="ad-input mono" readOnly value={link} aria-label="Invite link" data-testid="invite-link" style={{ flex: '1 1 280px', fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
          <button
            type="button"
            className="ad-btn line"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}
    </div>
  );
}

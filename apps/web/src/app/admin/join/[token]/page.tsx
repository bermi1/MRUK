import Link from 'next/link';
import { JoinForm } from '@/components/admin/JoinForm';
import { staff2faRequired } from '@/server/auth';
import { findInvite, inviteStatus } from '@/server/invites';
import { currentStaffSession } from '@/server/session';

export const metadata = { title: 'Join Commerce OS', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Single-use staff invite link created in Admin › Settings › Admin users. */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findInvite(token);
  // Joining signs the person in, which refreshes this page: they keep the form (authenticator step) for their own invite.
  const s = found?.usedById ? await currentStaffSession() : null;
  const inv = found && (inviteStatus(found) === 'pending' || (!!s?.staff && s.staff.id === found.usedById)) ? found : null;
  return (
    <main className="ad-login">
      <section className="art" aria-hidden="true">
        <div className="ad-row" style={{ gap: 12 }}>
          <div style={{ background: '#fff', borderRadius: 10, padding: '5px 7px', display: 'flex' }}>
            <img src="/brand/mruk.png" alt="" style={{ height: 26 }} />
          </div>
          <div>
            <div style={{ fontWeight: 600 }}>Commerce OS</div>
            <div style={{ fontSize: 12, color: '#AEB6D8' }}>Mr UK and Skywood</div>
          </div>
        </div>
        <div>
          <h1>Welcome to the team.</h1>
          <p>Create your staff account. Your Admin has chosen which brands and work areas you can see.</p>
        </div>
        <div />
      </section>
      <section className="pane">
        {inv ? (
          <JoinForm token={token} name={inv.name} email={inv.email} twoFactor={staff2faRequired()} />
        ) : (
          <div className="box" data-testid="join-invalid">
            <h2>This invite link cannot be used</h2>
            <p className="ad-sub" style={{ fontSize: 13.5, lineHeight: 1.5 }}>
              It may have expired, been used already or been revoked. Ask your Admin for a new link. Already have an account? <Link href="/admin/login">Sign in</Link>.
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

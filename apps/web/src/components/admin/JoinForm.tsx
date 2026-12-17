'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { beginEnrolAction, joinStaffAction, verifyTotpAction } from '@/app/actions/admin';
import { checkStaffPassword } from '@/lib/password';

/** Invite link: name, email and password, then (when required) authenticator set-up, then into the admin. */
export function JoinForm({ token, name: invitedName, email: lockedEmail, twoFactor }: { token: string; name: string; email: string; twoFactor: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<'details' | 'enrol' | 'totp'>('details');
  const [name, setName] = useState(invitedName);
  const [email, setEmail] = useState(lockedEmail);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [website, setWebsite] = useState('');
  const [code, setCode] = useState('');
  const [enrol, setEnrol] = useState<{ secret: string; qr: string } | null>(null);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const rules = checkStaffPassword(password, email).rules;

  const done = () => {
    router.replace('/admin');
    router.refresh();
  };

  const submitDetails = () =>
    start(async () => {
      setError('');
      const r = await joinStaffAction(token, { name, email, password, confirm, website });
      if (!r.ok) return void setError(r.error);
      setPassword('');
      setConfirm('');
      if (r.data?.next === 'done') return done();
      if (r.data?.next === 'enrol') {
        const e = await beginEnrolAction();
        if (!e.ok) return void setError(e.error);
        setEnrol(e.data ?? null);
        setStep('enrol');
      } else setStep('totp');
    });

  const submitCode = () =>
    start(async () => {
      setError('');
      const r = await verifyTotpAction(code);
      if (!r.ok) {
        setCode('');
        return void setError(r.error);
      }
      done();
    });

  return (
    <form
      className="box"
      aria-label="Create your staff account"
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 'details') submitDetails();
        else submitCode();
      }}
    >
      {step === 'details' && (
        <>
          <div>
            <h2>Create your staff account</h2>
            <p className="ad-sub" style={{ fontSize: 13.5 }}>
              This link works once.{twoFactor ? ' Next you set up an authenticator app on your phone.' : ''}
            </p>
          </div>
          <label className="ad-field">
            Full name
            <input name="name" autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="ad-field">
            Work email
            <input type="email" name="email" autoComplete="username" required maxLength={160} value={email} readOnly={!!lockedEmail} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="ad-field">
            Password
            <input type="password" name="password" autoComplete="new-password" required maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <ul className="ad-muted2" style={{ fontSize: 12, margin: '-4px 0 0', paddingLeft: 18 }} aria-label="Password rules">
            {rules.map((r) => (
              <li key={r.key} style={{ color: password && r.ok ? '#16825D' : undefined }}>
                {r.label}
              </li>
            ))}
          </ul>
          <label className="ad-field">
            Repeat password
            <input type="password" name="confirm" autoComplete="new-password" required maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          {/* Bot protection: humans never see or fill this field. */}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, opacity: 0 }} />
        </>
      )}
      {step === 'enrol' && enrol && (
        <>
          <div>
            <h2>Set up two-factor sign-in</h2>
            <p className="ad-sub" style={{ fontSize: 13.5, lineHeight: 1.5 }}>Scan this code with Google Authenticator, Microsoft Authenticator or 1Password, then enter the 6-digit code it shows.</p>
          </div>
          <div className="qr">
            <img src={enrol.qr} alt="QR code for your authenticator app" width={180} height={180} />
          </div>
          <div>
            <div className="ad-sub" style={{ marginBottom: 4 }}>Can&apos;t scan? Enter this key manually:</div>
            <div className="secret" data-testid="totp-secret">
              {enrol.secret}
            </div>
          </div>
        </>
      )}
      {step === 'totp' && (
        <div>
          <h2>Enter your 6-digit code</h2>
        </div>
      )}
      {step !== 'details' && (
        <label className="ad-field">
          Authentication code
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus style={{ letterSpacing: '0.3em', fontSize: 18 }} />
        </label>
      )}
      {error && (
        <div className="ad-alert" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="ad-btn block" disabled={pending} aria-busy={pending}>
        {pending ? 'Checking…' : step === 'details' ? 'Create account' : 'Verify and finish'}
      </button>
    </form>
  );
}

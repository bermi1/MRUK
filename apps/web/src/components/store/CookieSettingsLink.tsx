'use client';
/** Footer link that reopens the cookie notice in settings mode. */
export function CookieSettingsLink({ label }: { label: string }) {
  return (
    <button type="button" className="ck-foot" onClick={() => window.dispatchEvent(new Event('bt:cookie-settings'))}>
      {label}
    </button>
  );
}

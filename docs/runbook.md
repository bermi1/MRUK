# Runbook

## Deploy
1. Managed PostgreSQL 16 (pgvector enabled), object storage (S3-compatible), CDN in front of the app.
2. Set environment from `.env.example` (production: real `ENCRYPTION_KEY`, `SESSION_SECRET` ≥ 32 chars, `APP_URL`, `DEV_SHOW_OTP=false`, adapters `live` once credentials exist).
3. `pnpm install --frozen-lockfile && pnpm db:generate && pnpm --filter @bt/db exec prisma db push && pnpm build && pnpm start`.
4. Seed only once on an empty database (`pnpm db:seed` wipes data).

## Rotate keys
- `SESSION_SECRET`: rotating signs everyone out and invalidates order-confirmation links.
- `ENCRYPTION_KEY`: requires re-encrypting `*Enc` columns (decrypt with old key, encrypt with new) — do it in a maintenance window.

## Operations
- Unpaid card/Azania-account orders auto-cancel after 30 min (run on checkout and dashboard load). For a cron, call `releaseExpiredReservations()`.
- Rate limits are in-memory per instance; for multiple instances move `server/ratelimit.ts` to Redis.
- Logs never contain message bodies, NIDA, salary or account numbers.

## Incidents
- Azania Bank API down: Salary Advance orders stay in `bank_review`; staff can request decisions later from Admin › Salary Advance.
- SMS down: orders still complete; customers can see status via Track order.

## Locked out of the admin: break-glass reset
Use when staff know their password but cannot pass "Enter your 6-digit code" (authenticator lost), or nobody can sign in at all. Needs only Vercel access; it runs during the build (`packages/db/src/deploy.ts` → `break-glass.ts`).

1. Vercel › Project › Settings › Environment Variables, environment **Production** (tick only that one):
   - `STAFF_RESET_EMAIL` = the staff email(s), comma-separated, e.g. `bernard@bermitechs.com,finance@mruk.co.tz` (case does not matter).
   - `STAFF_RESET_PASSWORD` = a temporary password of **at least 12 characters** (shorter = skipped with a warning). Share it with the person by phone, never in chat or email.
   - Optional, pre-launch only: `STAFF_RESET_ALL_2FA` = `true` switches the authenticator off for every staff member.
2. Deployments › latest Production deployment › ⋯ › **Redeploy**.
3. In the build log look for: `[db:deploy] Break-glass reset applied for N account(s): b*****d@bermitechs.com…`. The password and full emails are never printed. Each account gets an audit entry (`system:break-glass`, `staff.break_glass_reset`).
4. **Immediately delete `STAFF_RESET_EMAIL` and `STAFF_RESET_PASSWORD`** (and `STAFF_RESET_ALL_2FA`) in Vercel. No redeploy is needed for the removal. (If left in place, later builds do nothing for the same values, but a leaked temporary password stays valid until the person changes it.)
5. The person signs in with their email + the temporary password:
   - if two-factor is required on the server (see below), they first scan a **new QR code** with an authenticator app (Google Authenticator, Microsoft Authenticator) and type the 6-digit code;
   - they are then sent to My account and must choose a new password before anything else works (`mustChangePassword`).

What the reset does per account: new temporary password (same scrypt hash as sign-in), authenticator removed, must change password, re-activated, lockout cleared, its sign-in rate limits cleared, signed out everywhere.

**Is two-factor required?** Controlled by the environment variable `STAFF_2FA_REQUIRED` (in `apps/web/src/server/auth.ts`, `staff2faRequired()`): not set or `true` = required (default, production); `false` = email + password only. Admin › Settings › Security and `/api/health` (`staff2faRequired`) show the current mode. Changing it needs a redeploy.

**Before launch:** CLAUDE.md requires staff TOTP. Make sure `STAFF_2FA_REQUIRED` is unset or `true`, `STAFF_RESET_ALL_2FA` is removed, and every staff member has enrolled an authenticator (Admin › Settings › Admin users shows "2FA On").

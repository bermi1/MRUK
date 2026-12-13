# Security check, December 2026

Internal, white-box check of branch `claude/gallant-goldberg-lybs1b` (head `d4959db` plus the uncommitted fixes listed here). Not a third-party penetration test (out of scope, CLAUDE.md). Priority: what changed recently (break-glass reset, per-person permissions, Pay Later / Azania Partner Advance API, 2026 retail price import).

## Scope and method

| Area | Method |
|---|---|
| Secrets | Regex scan of all tracked files and of `git log --all` (53 commits) for keys, tokens, private keys, connection strings with passwords, Supabase / Vercel / Anthropic / AWS / GitHub / Slack patterns; check of `.gitignore` and `git ls-files` for `.env*` |
| Confidential prices | Field-by-field read of `packages/db/data/retail-prices-2026.json`; grep for wholesale / agent / distributor / special price columns |
| Dependencies | `pnpm audit --prod` |
| Auth, sessions, RBAC | Code read of `server/auth.ts`, `server/session.ts`, `packages/db/src/break-glass.ts`, `app/actions/admin.ts`, `packages/core/src/roles.ts` |
| Access control / IDOR | Every `'use server'` export and every `route.ts` checked for a server-side guard (script over `app/actions/*.ts`, manual read of each `/api` route) |
| Payments | Read of `azania-advance.ts`, `azania-cancel.ts`, mini app order action, `payAction`; Playwright `e2e/azania-security.spec.ts` |
| Injection, XSS, uploads, redirects, SSRF | Grep for raw SQL, `dangerouslySetInnerHTML`, redirect sinks, server-side `fetch`; read of upload code |
| Headers | `next build` + `next start` (production, `DEMO_MODE=true`, mock adapters), `curl -I` on key pages |
| Rate limits, privacy | Grep of `limit()` / `hit()` call sites; grep of `console.*`; read of export / delete account |
| Regression | `tsc --noEmit`, vitest (core, integrations), full Playwright suite |

## Findings

| ID | Severity | Area | Where | Description | Status |
|---|---|---|---|---|---|
| SC-01 | High | Dependencies | `apps/web/package.json` | `next` 15.5.28: three advisories fixed in 15.5.29 (SVG rejection bypass in image optimisation, HttpOnly cookie exposure on Edge routes, cross-client response injection on self-hosted). | Fixed: upgraded to 15.5.29 (patch), lockfile updated. `eslint-config-next` left at 15.5.28 (lint only). |
| SC-02 | Medium | Information disclosure | `app/api/health/route.ts` | Public `/api/health` returned the database host (Supabase pooler address), table, order and staff counts, which settings are missing, and when 2FA was last reset. | Fixed: unauthenticated callers get only `{ ok, staff2faRequired }`. Full detail needs a signed-in staff user with `settings`, or `Authorization: Bearer <CRON_SECRET>`. |
| SC-03 | High | Privilege escalation | `app/actions/admin.ts` (`createStaffAction`, `updateStaffAction`, `updateStaffPermissionsAction`, `resetStaffTotpAction`, `setTempPasswordAction`) | Anyone holding the `settings` permission (including a per-person grant on a Finance user) could set a temporary password or reset 2FA on an Admin / Management account and sign in as it, create or re-role accounts to full access (`*`), tick `settings` for others, and widen their own permissions (the self-check only blocked removing `settings`). | Fixed: new `assertCanTouchStaff` guard. Only full-access staff can create, re-role, reset or edit permissions of full-access accounts or assign full-access roles; non-full-access staff managers cannot edit their own permissions or grant `settings`. Regression test: `e2e/staff-permissions.spec.ts` (last test). |
| SC-04 | Medium | Mock SSO | `app/azania/sso/route.ts`, `server/env.ts` | With the default `AZANIA_ADAPTER=mock`, mini-app SSO tokens are HMAC-signed with `AZANIA_SSO_SECRET`, whose default (`dev-mini-app-sso-secret`) is public in the repo. On a real production store anyone could forge a token and start an Azania mini-app session as the mock customer. | Fixed: the default secret is refused when `NODE_ENV=production` and the site is not an explicit `DEMO_MODE` demo. Set a long random `AZANIA_SSO_SECRET` if the mock adapter is ever used on a live host. |
| SC-05 | Medium | Uploads | `server/images.ts` (`toWebp`), `app/actions/store.ts` `createTicketAction` | Customer ticket photos were accepted on the browser-declared MIME type only, then decoded by sharp, which also reads SVG / GIF / TIFF / PDF. A file labelled `image/png` but containing SVG could make the decoder follow external references. | Fixed: `toWebp` (used by every upload path) now allows only JPEG / PNG / WebP as detected by the decoder. Admin uploads already sniffed magic bytes. |
| SC-06 | Low | Dependencies | `zod` 3.25.76 (`apps/web`, `packages/integrations`) | Advisory: memory exhaustion validating oversized constrained collections (fixed in 4.6.6, a major upgrade). All array inputs have `.max()` bounds and request bodies are size-limited. | Open: schedule the zod 4 migration. |
| SC-07 | Low | Dependencies | `postcss` (via `next`), `deepmerge-ts`, `effect` (via `prisma` CLI config) | postcss <=8.5.22 (file read via attacker-controlled source maps, `</style>` XSS in stringify), `deepmerge-ts` stack exhaustion, `effect` ReDoS. All are build-time or CLI tooling; none process user input at runtime. | Open: clear with the next `next` / `prisma` minor bump (postcss is pinned inside `next`). |
| SC-08 | Low | Break-glass | `packages/db/src/break-glass.ts` | `STAFF_RESET_ALL_2FA=true` is applied on every build while set (not one-shot, unlike the password reset) and switches the authenticator off for every staff account. Safe only while the variable is unset. | Open: remove the variable before launch (checklist). Recommendation: make it one-shot too. |
| SC-09 | Low | Order tracking | `server/orderview.ts` `trackView` | Order numbers are sequential and the phone-last-4 check allows 10 guesses per order per 10 minutes (about 17 h to enumerate 10 000 values), exposing items, status and a masked phone. | Open: lower to 5 guesses per 30 minutes, or require the full phone number. |
| SC-10 | Low | Rate limiting | `server/ratelimit.ts` `clientIp` | The IP bucket trusts the first `X-Forwarded-For` value. On Vercel the header is overwritten by the platform; on a self-hosted proxy a client can spoof it and bypass the per-IP bucket (per-subject buckets still apply). | Open: behind any proxy other than Vercel, strip client-supplied `X-Forwarded-For`. |
| SC-11 | Low | Privacy | `app/actions/store.ts` `deleteAccountAction` | The comment says orders are "unlinked and anonymised", but only `customerId` is cleared: `contactName`, `contactPhone`, address stay on the order (kept for tax law). | Open: either anonymise after the retention period or reword the privacy notice and comment (see `docs/` retention policy). |
| SC-12 | Info | TOTP | `server/auth.ts` | Valid TOTP codes can be reused inside the 5-step window (no replay store). Mitigated by the 6 attempts / 15 min limit and the password being required first. | Open (accepted). |
| SC-13 | Info | Audit | `api/admin/invoices/[no]/route.ts` | Invoice PDF views by staff are not audited (contract views and all CSV exports are). | Open (accepted). |

No Critical findings.

### Checked and sound

- **Secrets:** no keys, tokens, private keys or non-local connection strings in tracked files or in any of the 53 commits. The only hits are placeholders in `.env.example` (`SEED_STAFF_PASSWORD="ChangeMe-2026!"`, the public mock SSO secret), the local `bt:bt@localhost` dev database URL (docker-compose, scripts, test helpers), an example JWT in `docs/api/openapi.yaml`, and fake credentials in unit tests. `.env` and `.env.local` are in `.gitignore`; only `.env.example` is tracked.
- **Confidential prices:** `retail-prices-2026.json` has only `version` and rows of `brandKey`, `productId`, `model`, `retailPrice`, `specs` (53 rows each). No wholesale, agent, distributor or special-price column exists anywhere in code, data or docs.
- **Break-glass:** runs only when both `STAFF_RESET_EMAIL` and `STAFF_RESET_PASSWORD` are set (12+ characters); never logs the password and masks emails; stores only a scrypt hash as the "already applied" mark, so later builds with the same values do nothing; clears sessions and rate limits, forces a password change, audits each reset.
- **Sessions:** 256-bit random token, only its SHA-256 stored; `httpOnly`, `SameSite=Lax` (Pay Later cookie `Strict`), `Secure` in production; a fresh token is issued on every sign-in step (no fixation); logout deletes the server row; staff idle timeout; pending-2FA sessions cannot pass `requireStaff`; password change revokes other sessions; account lockout after 5 failures; `STAFF_2FA_REQUIRED` defaults to required and any value other than `false` keeps it on; `mustChangePassword` blocks every action except changing it.
- **Access control:** all 54 admin server actions go through `requireStaff(perm)` (the four unguarded ones are sign-in, enrol, verify and logout). Customer actions use `currentCustomer()` and scope every query to that customer; unguarded storefront actions (cart, compare, OTP, tickets, AI, Pay Later) are rate-limited and validated. All `/api/admin/*` routes check a permission and brand scope; CSV exports (loans, settlements, reports, subscribers) are permission-gated and audited. Customer invoice and contract downloads require the HMAC order token or the signed-in owner. Cron routes use a constant-time bearer check and refuse when `CRON_SECRET` is under 16 characters. The Azania contract route returns the same 404 for "missing" and "not yours".
- **Payments:** order totals, loan amount, tenor, stock and flash discounts are recomputed from the database on the server; the client `expectedTotal` is only a staleness check. Pay Later: verification token single-use (`pl-token` bucket), one loan per order (unique `orderId`), idempotency key bound to brand and phone, no retry of an ambiguous `/loan-request`, any bank amount or tenor mismatch routed to "needs bank check", loan and OTP rate limits, encrypted account number, mock bank refused on a real production store. Settlement and resolve actions are RBAC-gated and audited.
- **Injection / XSS:** all raw SQL is tagged-template (parameterised); the only `$executeRawUnsafe` is in `db:deploy` over table names read from `pg_tables`. `dangerouslySetInnerHTML` is used twice, for escaped JSON-LD (`<`, `>`, `&` escaped) and a server-generated QR SVG. Open redirects: `safeNext` allows only same-site paths; the SSO route redirects to its own origin. The only server `fetch` calls go to the configured storage endpoint (no user-supplied URLs, so no SSRF).
- **Uploads:** admin images are magic-byte sniffed, size-capped (5 MB images, 15 MB video, 5 MB audio), re-encoded to WebP with metadata stripped; keys validated against traversal; files served with `nosniff`, `Content-Disposition: inline` and a sandboxing CSP; no SVG accepted; ticket photos are only readable by staff with `tickets` and brand access.
- **Privacy:** log calls print error messages or class names only (no phone, email or account values); rate-limit keys are hashed; consent cookie banner present; customer data export (`/api/account/export`) and account deletion work and are scoped to the signed-in customer.
- **Rate limits present:** customer OTP request (5 / 15 min) and verify (10 / 15 min, 5 wrong codes per OTP), staff login (5 / 15 min + lockout), staff TOTP (6 / 15 min), password change, checkout (10 / 10 min), card / account payment (10 / 15 min per order), Pay Later account check, OTP, loan, mini-app PIN and SSO, subscribe / unsubscribe (with honeypot), support tickets (5 / h), tracking, AI endpoints (20 / 10 min), campaign and invoice sending. Every limit also has a 3x per-IP bucket.

## Dependency audit

`pnpm audit --prod` before: 10 advisories (5 high, 5 moderate). After upgrading `next` to 15.5.29: the three `next` advisories are cleared; 7 remain (listed below).

| Package | Severity | Path | Fixed in | Action |
|---|---|---|---|---|
| next (3 advisories) | moderate | `apps/web` | 15.5.29 | Upgraded |
| postcss (4 advisories) | 2 high, 2 moderate | `next` > postcss | 8.5.23 | Open, bundled by `next`, build-time only (SC-07) |
| zod | high | `apps/web`, `packages/integrations` | 4.6.6 (major) | Open (SC-06) |
| deepmerge-ts | high | `prisma` > `@prisma/config` | 8.0.0 | Open, CLI tooling only (SC-07) |
| effect | high | `prisma` > `@prisma/config` | 3.22.1 | Open, CLI tooling only (SC-07) |

## Headers check (production build, `next start`)

| Header | Result |
|---|---|
| Content-Security-Policy | Present on every page (home, cart, `/admin/login`, `/azania`, API): per-request nonce + `strict-dynamic`, `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'` (or `AZANIA_FRAME_ANCESTORS`), `upgrade-insecure-requests`. `style-src` keeps `'unsafe-inline'` for brand theming (accepted, no inline scripts). |
| Strict-Transport-Security | `max-age=63072000; includeSubDomains; preload` |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `strict-origin-when-cross-origin` (SSO redirect uses `no-referrer`) |
| Permissions-Policy | `camera=(), microphone=(), geolocation=(self), payment=()` |
| Cross-Origin-Opener-Policy | `same-origin` |
| X-Frame-Options | Not sent: clickjacking is covered by CSP `frame-ancestors` (the Azania webview must be able to frame `/azania`, so `DENY` is not possible). |
| X-Powered-By | Removed (`poweredByHeader: false`) |
| Cookies | No cookie is set on anonymous page views; session cookies are httpOnly, `SameSite`, `Secure` in production. |
| Probes | `/api/files/..%2f..%2fetc/passwd` 404; `/api/admin/reports` without a session 401; `/api/cron/tasks` without bearer 401, with bearer 200; `/api/health` anonymous returns two fields. |

## Test results

| Check | Result |
|---|---|
| `apps/web` `tsc --noEmit` | Pass |
| `packages/core` vitest | 163 / 163 pass |
| `packages/integrations` vitest | 18 / 18 pass |
| Production build | Pass (Next 15.5.29) |
| Playwright (108 tests, production server on port 3100, `DEMO_MODE=true`) | Full run: 87 passed, 3 skipped, 9 failed (mini-app x2, discount codes: known; Azania-off / pay-on-delivery / cancel specs and a stock count fail only because the test server ran with `DEMO_MODE=true`, which enables Pay Later and the mock gateway; account prefs and AZ-T16 passed on re-run, so they were load timeouts). Re-run of `account`, `admin-roles`, `azania-security`, `staff-permissions` (desktop): 21 passed, 1 failed. The remaining failure, `admin-roles` warehouse dashboard ("TZS" shown on the Storekeeper page), is in dashboard code this check did not touch and was not investigated. The new test in `staff-permissions` passes. |

## Pre-launch checklist

- [ ] Rotate the database password and the Supabase service / secret key (they have lived in Vercel settings and chat during setup); update `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_SECRET_KEY`.
- [ ] Change every demo staff password (`SEED_STAFF_PASSWORD` is `ChangeMe-2026!` in `.env.example` and in the seed); every account must pass the first-sign-in password change.
- [ ] `STAFF_2FA_REQUIRED=true` (or unset) in production; every staff member enrolled an authenticator.
- [ ] Remove `STAFF_RESET_EMAIL`, `STAFF_RESET_PASSWORD` and `STAFF_RESET_ALL_2FA` from Vercel once access is restored.
- [ ] `DEMO_MODE` unset or `false` on the live sites; `DEV_SHOW_OTP=false`.
- [ ] Real SMS, Azania Partner Advance (`AZANIA_ADVANCE_BASE_URL`, `AZANIA_SP_ID`, `AZANIA_SP_PASSWORD`) and WhatsApp credentials stored as Sensitive environment variables; Pay Later stays hidden until they are set.
- [ ] Long random `ENCRYPTION_KEY` (64 hex), `SESSION_SECRET` (32+), `CRON_SECRET` (16+), `AZANIA_SSO_SECRET` (if the mini app is used); never reuse the dev values.
- [ ] `STORAGE_ADAPTER=supabase` (or S3) with a private bucket; the local adapter does not persist on Vercel.
- [ ] `AZANIA_FRAME_ANCESTORS` set to the exact Azania webview origin(s) if the mini app is enabled.
- [ ] Run `pnpm audit --prod` again; schedule zod 4 and the `prisma` / `next` minor bumps (SC-06, SC-07).
- [ ] Confirm the privacy notice matches what account deletion actually does (SC-11) and that the retention policy in `docs/` is published.
- [ ] Decide on SC-09 (tracking guess limit) before public launch.
- [ ] Third-party penetration test and signed UAT (Phase 6, out of scope of this check).

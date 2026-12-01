# Azania Pay Later: threat model

Scope: Pay Later through the **Azania Partner Advance API (Draft 1)** on both stores (Mr UK, Skywood) and
the admin settlement desk. Method: STRIDE per trust boundary, each threat mapped to a required control
(`AZ-Cnn`) and an automated or review test (`AZ-Tnn`). Tests live in `e2e/azania-security.spec.ts`
(attacks against the mock) and `packages/core/test/azania-advance.test.ts` (pure rules). Results are
recorded in `PENTEST.md`, section "Azania Pay Later".

Status: written 2026-12-01 before the adapter landed (design review). Re-check every control against the
code once the builder's adapter, schema and checkout are in place.

## 1. The bank API in one paragraph (what we must defend around)

`POST` JSON `{header:{spId, spPassword, timestamp}, body, signature:null}`. The partner password travels in
every request body; there is **no request signing, no idempotency key, no status query and no reversal
endpoint**. `/check-user {accountNumber}` sends an OTP by SMS (5 min, 5 attempts). `/otp-verification
{accountNumber, otp}` returns `{verificationToken (single use, 15 min), limit}`. `/loan-request
{accountNumber, amount (string), tenorMonths (string), verificationToken}` returns COMPLETED `{loanId,
cbsReferenceNumber, loanAmount, tenorMonths, outstandingAmount, loanInterest}` or FAILED `{reason}`.
Errors: HTTP 400 `{error, errorDescription}`, codes 100 (auth / timestamp ±10 min), 1000 (account
unknown / inactive), 1001 (no OTP, expired, attempts used, amount > limit), 1002 (wrong OTP), 1003 (token
invalid / used), 999 (malformed). Client rules: tenor 1, 2 or 3 months; loan up to the limit, the rest in
cash; Azania settles within 24 h; one partner credential for both brands.

Consequence: **our server is the only place** where an order, a customer, an amount and a token are tied
together. The bank cannot tell which order or which shopper a loan belongs to, and cannot deduplicate or
undo. Every money-safety property below must be enforced by us.

## 2. Assets

| # | Asset | Why it matters |
|---|---|---|
| A1 | `spId` / `spPassword` (one credential, both brands) | Full partner impersonation: send OTPs to any account, book loans to any account with a valid token. |
| A2 | Customer Azania account number | Personal financial data (PDPA 2022); also the key for OTP spam and enumeration. |
| A3 | OTP and `verificationToken` | Together they are the customer's consent to borrow. A token is a bearer credential for one loan. |
| A4 | Bank `limit` | Credit information about the customer (PDPA); must not leak to others or into logs. |
| A5 | Loan record (`loanId`, `cbsReferenceNumber`, amount, tenor, interest, outstanding) | Debt owed by the customer; the reference Finance reconciles against. |
| A6 | Order ↔ loan binding, loan / cash split | Decides what is shipped against which money. |
| A7 | Settlement ledger (Azania owes us / we owe reversals) | Cash position; double counting hides losses. |
| A8 | Admin actions (mark settled, resolve UNKNOWN, reversal, dispute) and audit log | Insider fraud surface. |
| A9 | Stock reserved by Pay Later orders | Reservation abuse without paying. |

## 3. Trust boundaries and data flow

```
 Browser (shopper, untrusted)
   │  server actions over HTTPS (Next Origin check), session cookie, signed order token
 ┌─▼──────────────────────────── TB1 ───────────────────────────────┐
 │ apps/web server (trusted): checkout actions, rate limits, DB     │
 │   ├─ Postgres (TB3): AdvanceLoan, settlement ledger, RateLimit,  │
 │   │   AuditLog; account numbers encrypted (AES-256-GCM)          │
 │   └─ Azania adapter (server-only module)                         │
 └─────┬───────────────────────────── TB2 ──────────────────────────┘
       │ HTTPS POST with spId/spPassword in body (no signing, no mTLS yet)
   Azania Partner Advance API (external, trusted for decisions, untrusted for input shape)
       │ SMS OTP to the customer's phone (out of band)
 Staff browser (TB4): /admin settlements and /admin/loans, staff session + RBAC + brand scope
 Cron / scheduler (TB5): overdue marking, stale PENDING sweep, bearer CRON_SECRET
```

- **TB1 shopper → server:** everything from the browser is attacker-controlled: order number, account,
  OTP, amount, tenor, split, token (if ever sent to the browser), brand, headers.
- **TB2 server → Azania:** the credential leaves our infrastructure in clear JSON (TLS only). Responses
  are parsed as untrusted input (shape, types, amounts).
- **TB3 server → DB:** at-rest exposure (backups, read replicas, support staff with SQL).
- **TB4 staff → admin:** insiders and stolen staff sessions (staff 2FA is currently off, PENTEST ORD-15).
- **TB5 cron / webhooks:** any unauthenticated route that changes loan or settlement state.

## 4. STRIDE threats and required controls

| ID | STRIDE | Threat | Control | Tests |
|---|---|---|---|---|
| TH-01 | S | Customer A confirms a loan on customer B's order (order number is sequential). | AZ-C01 | AZ-T01 |
| TH-02 | S / E | A verification token obtained for account X is used for another account, another order or another brand. | AZ-C02 | AZ-T02 |
| TH-03 | S | Shopper books a loan on someone else's Azania account (needs the victim's OTP; social engineering "read me the code"). | AZ-C03 | AZ-T03 (review) |
| TH-04 | T | Client sends `amount` > limit, > order total, negative cash part, 0, negative, float `1000.5`, exponent `1e6`, hex `0x10`, `"  5000 "`, `"5000abc"`, 20-digit numbers, `NaN`/`Infinity`. | AZ-C04 | AZ-T04 |
| TH-05 | T | Tenor 0, 4, 6, 12, `"3.0"`, `"03"`, `-1`, `"1e0"`. | AZ-C05 | AZ-T05 |
| TH-06 | T | Order total or cart changed between OTP verification and loan request (add items after the split was computed; swap to a dearer product). | AZ-C06 | AZ-T06 |
| TH-07 | T | Bank response tampered / unexpected: `loanAmount` ≠ requested, tenor differs, amounts as floats, missing `loanId`. | AZ-C07 | AZ-T07 |
| TH-08 | R | Customer later denies having borrowed; staff deny marking a settlement. | AZ-C08 | AZ-T08 |
| TH-09 | I | `spPassword` in client bundle, `NEXT_PUBLIC_*`, error messages, logs, server action responses, git. | AZ-C09 | AZ-T09 |
| TH-10 | I | Account number, OTP, token or limit in logs, audit diffs, analytics, URLs or error pages. | AZ-C10 | AZ-T10 |
| TH-11 | I | Account enumeration via `/check-user` (1000 vs success reveals which accounts exist / are active). | AZ-C11 | AZ-T11 |
| TH-12 | I | Account numbers readable at rest (DB dump, backups, support SQL). | AZ-C12 | AZ-T12 |
| TH-13 | D | SMS flooding: repeated `/check-user` for one account (harass a victim, burn the bank's SMS budget, get our credential throttled or blocked for both brands). | AZ-C11 | AZ-T13 |
| TH-14 | D / S | OTP brute force across resends (5 tries × unlimited fresh codes). | AZ-C13 | AZ-T14 |
| TH-15 | D | Stock reservation by Pay Later orders that never complete. | AZ-C14 | AZ-T15 |
| TH-16 | T / E | Double submit / race: two concurrent confirms create two loans for one order (bank has no idempotency key). | AZ-C15 | AZ-T16 |
| TH-17 | T | Replay of a captured confirm request after success (new loan with a fresh token, same order). | AZ-C15 | AZ-T17 |
| TH-18 | T | Timeout / 5xx / network error after the bank booked the loan; an automatic retry books a second loan. | AZ-C16 | AZ-T18 |
| TH-19 | S | Clock skew > 10 min → every call fails with 100; or a captured request replayed by someone on the path within 10 min. | AZ-C17 | AZ-T19 |
| TH-20 | E | Staff without permission (or other brand) mark settled, resolve UNKNOWN as COMPLETED, edit amounts, trigger reversal. | AZ-C18 | AZ-T20 |
| TH-21 | T | Settlement marked twice, or a reversal netted twice; ledger totals wrong. | AZ-C19 | AZ-T21 |
| TH-22 | T / E | Cancel after dispatch (or after delivery without a return) to create a reversal while keeping the goods; cancel while loan UNKNOWN. | AZ-C20 | AZ-T22 |
| TH-23 | T | CSRF on server actions / route handlers that confirm loans or change settlements. | AZ-C21 | AZ-T23 |
| TH-24 | S / T | Unauthenticated cron / webhook route marks loans COMPLETED or settlements SETTLED. | AZ-C22 | AZ-T24 |
| TH-25 | E | Credential shared by both brands: a Skywood flow books loans recorded against Mr UK (or a brand that has Pay Later switched off). | AZ-C23 | AZ-T25 |
| TH-26 | S | Mock adapter or mock OTP accepted on production (mirrors ORD-01). | AZ-C24 | AZ-T26 |
| TH-27 | I | Bank `errorDescription` passed verbatim to the shopper (internal detail, account state). | AZ-C10 | AZ-T10 |
| TH-28 | D | Injection via bank responses (very long strings, HTML in `reason`) shown in admin. | AZ-C07 | AZ-T07 |

## 5. Required controls

**AZ-C01 Order ownership.** Every Pay Later action (`check-user`, `verify`, `confirm`) requires the order's
signed token (as `payAction`, ORD-03) or the owning session, re-checked server-side on each step. Order
must be in the brand's store, unpaid, method `pay_later`, and have no loan in PENDING / COMPLETED /
UNKNOWN / REVERSAL_DUE.

**AZ-C02 Token binding.** The `verificationToken` never reaches the browser. Store it server-side (or
encrypted) in a short-lived Pay Later attempt row bound to `{orderId, brand, accountHash, limit,
expiresAt (≤ 15 min, minus margin), usedAt}`. The confirm step takes only the attempt id + the order token;
the account number and token come from the row. Mark the row used inside the same transaction that writes
the PENDING loan.

**AZ-C03 Consent.** OTP screen states the amount, tenor, account (masked) and that the customer is
borrowing from Azania; consent recorded (PDPA) with timestamp. Copy warns "never share this code".

**AZ-C04 Amount validation.** The client may send only the chosen loan amount as a JSON number / digit
string matching `^[1-9]\d{0,9}$`; parse with `Number`, require `Number.isSafeInteger`. Server recomputes
`splitPayment(orderTotalFromDb, limitFromAttemptRow, chosen)`; `loan ≤ min(limit, total)`, `loan ≥
MIN_LOAN_AMOUNT`, `cash = total − loan ≥ 0`. TZS whole shillings only; amount sent to the bank as
`String(loan)` (no decimals, no thousands separator, no exponent).

**AZ-C05 Tenor whitelist.** Zod `z.union([z.literal(1), z.literal(2), z.literal(3)])` (or coerced digit
string `^[123]$`); sent as `String(tenor)`.

**AZ-C06 Price lock.** Snapshot the order total and lines when the loan split is computed; refuse confirm
if the order total changed, the order left `placed`, or the cart / order lines differ.

**AZ-C07 Response validation.** Zod-parse every bank response. COMPLETED requires `loanId` and
`cbsReferenceNumber` (bounded strings), `loanAmount` == requested amount and `tenorMonths` == requested
tenor; a mismatch → UNKNOWN + alert, never COMPLETED. Bank strings are length-capped and rendered as
text only.

**AZ-C08 Non-repudiation.** OrderEvent + AuditLog for every step (otp sent, verified, loan requested,
outcome, settlement change) with actor, time, masked account, amounts, bank references; no OTP / token.

**AZ-C09 Secret handling.** `AZANIA_SP_ID` / `AZANIA_SP_PASSWORD` read only in a server-only module
(`import 'server-only'`), never `NEXT_PUBLIC_*`, never in `.env.example` values, never returned from an
action. The adapter's error type carries code + our message only; the request envelope is never logged or
attached to errors. Production refuses to start the live adapter with empty or placeholder values. Rotate
on staff departure / any suspected leak (one credential = both brands).

**AZ-C10 No PII in logs.** Log adapter outcomes as `{endpoint, code, durationMs, orderId}` only.
Shopper-facing messages are our own fixed copy keyed by bank code; `errorDescription` stays server-side
(and is length-capped in the admin view). Account shown as `maskAccount()` everywhere.

**AZ-C11 Anti-enumeration and SMS budget.** `check-user` rate limited per account hash (e.g. 3 / 15 min,
`OTP_RESEND_SECONDS` = 60 s between sends), per order (5 / hour), per session / IP (10 / hour) and a global
circuit breaker. Response to the shopper is the same for "code sent" and "account not found / inactive"
where possible (DEFAULT, see Q3); bot protection (Turnstile) before the first send.

**AZ-C12 Encryption at rest.** Account number stored with `encrypt()` (AES-256-GCM, `packages/db/src/
crypto.ts`) plus a keyed hash (HMAC-SHA-256) for lookups and rate-limit keys. Never store the OTP; store
the token encrypted and delete it after use / expiry. Limit stored only on the attempt / loan row.

**AZ-C13 OTP brute-force limit across codes.** Besides the bank's 5 attempts per code, we cap verifies per
order and per account hash (e.g. 10 / hour) so a fresh code does not reset the attacker's budget.

**AZ-C14 Reservation expiry.** Pay Later orders without a COMPLETED loan release stock after a TTL
(DEFAULT 30 min) through the existing order-expiry path; UNKNOWN keeps stock until resolved.

**AZ-C15 Exactly one loan per order.** Before calling `/loan-request`, insert the AdvanceLoan row in
PENDING inside a transaction guarded by a **unique constraint on `orderId`** for live statuses (partial
unique index, or a unique `orderId` with FAILED rows archived), plus the token-attempt `usedAt` guard. The
loser of a race gets "already in progress" and never reaches the bank. A second confirm after COMPLETED
is refused without a bank call.

**AZ-C16 Unknown outcome is terminal for automation.** Timeout, network error, 5xx, unparsable body or
response mismatch → loan UNKNOWN ("Needs bank check"), order held, **no automatic retry** (the token is
single-use; a retry with a new token could book a second loan). Only Finance moves UNKNOWN → COMPLETED
(with `loanId` / CBS reference from Azania) or FAILED, audited. A stale PENDING sweep (e.g. > 2 min) moves
to UNKNOWN, not FAILED. Adapter timeout set explicitly (DEFAULT 30 s).

**AZ-C17 Timestamp.** Generate in Africa/Dar_es_Salaam (`yyyy-MM-dd HH:mm:ss`, UTC+3) from the server
clock (NTP); alert on bank code 100. TLS 1.2+ with certificate validation; no proxies that log bodies.

**AZ-C18 Admin RBAC.** Settlement / loan mutations need a dedicated permission (DEFAULT: Finance and
Super admin), brand scope check, Zod input, `AuditLog` on every mutation, and reads of /admin/loans also
behind a permission (credit data). Amounts are never editable; only status transitions through
`assertSettlementTransition` / `assertLoanTransition`.

**AZ-C19 Ledger integrity.** One settlement item per loan (unique `loanId` + kind); status changes by
guarded `updateMany({where:{id, status: from}})` so a concurrent second "mark settled" updates 0 rows;
SETTLED is terminal (already in core). Reversal item unique per loan.

**AZ-C20 Cancellation rules.** Use `cancellationOutcome()` server-side only: refused while PENDING /
UNKNOWN, refused when out for delivery, after delivery only as a recorded return. Reversal creation is a
Finance action, audited, at most once per loan.

**AZ-C21 CSRF.** Mutations only through server actions (Next Origin check) or POST routes with Origin +
SameSite cookies; no GET that changes state.

**AZ-C22 Cron / webhook.** Any cron route needs `Authorization: Bearer CRON_SECRET` (constant-time,
disabled when unset) and may only move AWAITING → OVERDUE and PENDING (stale) → UNKNOWN. No webhook from
Azania exists in Draft 1, so no route may accept "bank says COMPLETED" from outside.

**AZ-C23 Brand separation.** Loan row records the brand of the order; brand Pay Later switch checked
(live DB read) on every step; admin brand scope on loans and settlements. Partner credential shared, so
per-brand reporting relies on our records (ask Azania for a per-brand reference field, Q8).

**AZ-C24 Mock gating.** Mock adapter and any fixed test OTP only when `AZANIA_ADAPTER=mock` and
(development or `DEMO_MODE=true`), as `mockGatewayAllowed`; live requires credentials.

## 6. Test plan

| Test | Attack | Expected | Where |
|---|---|---|---|
| AZ-T01 | A's session / token used on B's order at each step; swapped order number; missing / forged order token | Refused, no bank call, no loan row | e2e |
| AZ-T02 | Verify on order 1, confirm on order 2 (same customer); token with another account; another brand's store | Refused | e2e |
| AZ-T03 | Consent text and masked account on the OTP screen | Present | review / e2e |
| AZ-T04 | Amounts: `limit+1`, `total+1`, `0`, `-1`, `9999.5`, `"1e6"`, `"0x10"`, `" 5000 "`, `"5000abc"`, `"99999999999999999999"`, `null`, `NaN` | Refused (Zod / split error); bank never receives a non-integer string | e2e + unit |
| AZ-T05 | Tenor `0, 4, 6, 12, -1, 1.5, "3.0", "03"` | Refused | e2e + unit |
| AZ-T06 | Add an item / change qty after the split; confirm | Refused (total changed) | e2e |
| AZ-T07 | Mock returns `loanAmount` ≠ requested, missing `loanId`, 10 kB `reason` with `<script>` | UNKNOWN / FAILED, text rendered escaped and capped | unit (adapter) + e2e admin |
| AZ-T08 | Each step writes OrderEvent / AuditLog without OTP / token / full account | Pass | e2e DB check |
| AZ-T09 | Grep `apps/web/.next/static` and server action responses for `spPassword`, `AZANIA_SP_PASSWORD` value, `spId` value | Absent | e2e (fs scan) |
| AZ-T10 | Force bank errors 100 / 999 / 1000–1003; check UI text and captured server logs | Fixed copy; no account / OTP / token / description in logs | e2e |
| AZ-T11 | `check-user` with existing vs unknown account | Same timing class and message (if Q3 accepted) | e2e |
| AZ-T12 | Read AdvanceLoan / attempt rows directly | Account ciphertext, not digits; no OTP column | e2e DB check |
| AZ-T13 | 10 rapid `check-user` for one account, then from other orders / sessions | Throttled after limit; resend cooldown honoured | e2e |
| AZ-T14 | 5 wrong OTPs, resend, 5 more, … | Capped per order / account hash beyond the bank's 5 per code | e2e |
| AZ-T15 | Abandoned Pay Later orders | Stock released after TTL; UNKNOWN keeps it | e2e / unit |
| AZ-T16 | 3 concurrent confirms on one order | Exactly one PENDING→COMPLETED loan, one bank call, others refused | e2e |
| AZ-T17 | Replay the confirm request after success; replay with a new valid token | Refused, no second loan | e2e |
| AZ-T18 | Mock times out / 5xx / garbage | Loan UNKNOWN, no retry (mock call count = 1), order held, admin shows "Needs bank check" | e2e |
| AZ-T19 | Timestamp format / zone; mock rejects skew > 10 min | Correct EAT format; code 100 surfaces as a generic error + log code | unit |
| AZ-T20 | Customer session, Warehouse role, other-brand Finance call settlement / loan actions | Refused 403 / error, no change, audit for successful ones only | e2e |
| AZ-T21 | Mark settled twice concurrently; settle a reversal twice | One transition, netting correct | e2e + unit |
| AZ-T22 | Cancel while UNKNOWN, while out for delivery, after delivery without return; double cancel | Refused / one reversal only | e2e + unit |
| AZ-T23 | Server action POST with foreign `Origin` | Refused by Next | e2e |
| AZ-T24 | Cron route without / wrong bearer; cron cannot set COMPLETED / SETTLED | 401 / no change | e2e |
| AZ-T25 | Pay Later on a brand with the switch off; Skywood order through Mr UK host | Refused | e2e |
| AZ-T26 | Production without DEMO_MODE using mock adapter | Pay Later not offered / refused | unit |

## 7. Asks to Azania Bank

1. **Request signing:** HMAC-SHA-256 over method + path + timestamp + nonce + body with a per-partner
   secret (fill the existing `signature` field), so `spPassword` stops travelling in every body and
   captured requests cannot be altered.
2. **Network controls:** IP allowlist for our egress IPs and/or **mTLS** client certificates.
3. **Idempotency key** on `/loan-request` (e.g. our `orderId` / attempt id, honoured for ≥ 24 h, returning
   the original result on repeat).
4. **Status query** (`/loan-status` by idempotency key or `loanId`) so UNKNOWN can be resolved
   automatically and safely.
5. **Reversal / cancellation endpoint** (full and partial) with its own idempotency key, and the rules for
   interest on a reversed loan.
6. **Partner reference field** on `/loan-request` (our order number + brand) echoed in settlement reports,
   or **separate credentials per brand**.
7. **Rate limits on their side** for `/check-user` and `/otp-verification` per account and per partner, and
   their behaviour when exceeded (so our limits sit below theirs).
8. **Uniform `/check-user` response** for unknown / inactive accounts, or confirmation that partners may
   mask it (anti-enumeration).
9. **Sandbox** with test accounts and the ability to force each error code, timeouts and partial outcomes.
10. **Settlement report / webhook** (signed) per loan with `loanId`, CBS reference, amount and value date.
11. **Credential lifecycle:** rotation procedure without downtime (two active passwords), and how to
    revoke on suspected compromise.
12. Confirm the **timestamp timezone** (EAT assumed), amount format (integer string, TZS), and whether the
    `limit` already accounts for loans in progress.

## 8. Open questions for the client (DEFAULTS used until answered)

- Q1 Who may resolve UNKNOWN and mark settlements: DEFAULT Finance + Super admin only.
- Q2 Minimum loan (DEFAULT TZS 10,000) and reservation TTL (DEFAULT 30 min).
- Q3 Mask account-not-found at check-user (better privacy, worse UX): DEFAULT mask after 3 attempts.
- Q4 Cancellation policy text (`CANCELLATION_POLICY_DRAFT`) pending client / Azania confirmation.

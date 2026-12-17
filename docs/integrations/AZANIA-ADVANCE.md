# Azania Bank Partner Advance API (Pay Later)

Technical integration notes for Pay Later in the web checkout of both brands (Mr UK and Skywood). Source of truth: Azania "Partner Advance API", Draft 1. Items marked **DEFAULT** are our assumptions, pending client or Azania confirmation (see "Open questions").

## Code map

| Concern | Where |
|---|---|
| Bank client (HTTP + mock), error mapping | `packages/integrations/src/azania-advance.ts` |
| Pure rules: tenor, split, loan and settlement state machines, batch day, netting, cancellation policy | `packages/core/src/azania-advance.ts` (unit tests: `packages/core/test/azania-advance.test.ts`) |
| Checkout steps, booking, retry safety, settlement mutations | `apps/web/src/server/azania-advance.ts` |
| Cancellation policy applied on order cancel | `apps/web/src/server/azania-cancel.ts`, called from `transitionOrder` |
| Checkout UI | `apps/web/src/components/store/PayLaterStep.tsx` (copy: `plx*` keys in `apps/web/src/lib/i18n.ts`, en + sw) |
| Server actions | `payLater{Start,Verify,Confirm}Action` in `apps/web/src/app/actions/store.ts`; settlement actions in `apps/web/src/app/actions/admin.ts` |
| Finance page | `/admin/settlements`; CSV `/api/admin/settlements/csv[?date=YYYY-MM-DD]` |
| Data | `AdvanceLoan`, `LoanSettlement` in `packages/db/prisma/schema.prisma` |
| Overdue sweep | `markOverdueSettlements` in the task sweep (`/api/cron/tasks` and lazy dashboard sweep) |

The mini app (`/azania`) signs the customer in with SSO, lets them pick a product and delivery region, then hands over to the same Pay Later checkout as the website (account number, SMS code, limit, 1/2/3 months, cash for the rest; order channel `azania`). We still ask for the account number and SMS code there until Azania confirms whether SSO replaces the OTP step (question 8). The earlier SSO + PIN + salary-affordability purchase (`placeAdvanceOrder`, `packages/integrations/src/azania.ts`) is no longer reachable from any screen; it is kept only for old records.

## Configuration

```
AZANIA_ADVANCE_BASE_URL=https://<azania-host>/partner-advance   # https required outside dev/test
AZANIA_SP_ID=MR_UK
AZANIA_SP_PASSWORD=<secret>                                     # host env settings only
```

All three set → live client; otherwise the mock. One partner credential is used for both brands. The values are server-only (never `NEXT_PUBLIC_*`, never sent to the browser). On a production build without `DEMO_MODE`, the mock refuses to sell (same rule as the mock card gateway). The admin Pay Later switch (`payLater.<brand>`) still gates everything: when it is off, no Azania copy or step is shown and the server refuses every step.

## Flow

1. **Account** (customer enters 10–16 digits) → `POST /check-user {accountNumber}` → `{exists, otpSent}`. The bank SMSes a 6-digit OTP (5 min, 5 attempts).
2. **OTP** → `POST /otp-verification {accountNumber, otp}` → `{verificationToken, limit}`. The token is single use and valid 15 min. It is kept with the account in an AES-256-GCM encrypted, httpOnly, SameSite=Strict cookie (`bt_pl`, 20 min); the browser only receives the masked account and the limit.
3. **Plan**: loan amount (slider/input, `MIN_LOAN_AMOUNT` ≤ loan ≤ min(limit, order total)), tenor 1, 2 or 3 months, split summary (loan part, cash part due at delivery or pickup), draft cancellation policy, typed signature, two consents.
4. **Confirm** → server re-checks the switch, cart total, tenor, split, consents; writes the order and the `AdvanceLoan` row (`PENDING`) in one transaction; then `POST /loan-request {accountNumber, amount:"50000", tenorMonths:"3", verificationToken}` (amount and tenor as strings).
5. **Result**: `COMPLETED` → loan + settlement + payments, order `approved`, pack task, SMS. `FAILED` → loan `FAILED`, order `rejected`, stock back, cart restored, customer sees a graceful message. No usable answer → `UNKNOWN` (see below).

The confirmation page shows the bank's `loanId`, `cbsReferenceNumber`, `loanInterest`, `outstandingAmount` and the cash due. Before confirmation we say only "interest and total repayment are confirmed by Azania Bank on approval": the API returns interest only after `/loan-request`, so we cannot show it earlier (question 1).

### Envelope

```json
{"header":{"spId":"MR_UK","spPassword":"<secret>","timestamp":"2026-12-01 12:00:00"},"body":{...},"signature":null}
```

`timestamp` is Africa/Dar_es_Salaam local time (UTC+3), must be within 10 minutes of the bank clock. Responses are zod-validated (`body` of the echoed envelope); anything else is `bad_response`. Timeout 15 s (AbortController).

### Error mapping

| HTTP / code | Typed code | Ambiguous? | Customer sees |
|---|---|---|---|
| 400 / 100 | `invalid_partner` | no | generic "couldn't start Pay Later" (ops alert: credentials, clock) |
| 400 / 1000 | `account_not_active` | no | generic (never reveals whether an account exists) |
| 400 / 1001 | `otp_unavailable` | no | "code expired" or "too many incorrect codes"; on loan-request: limit exceeded → declined |
| 400 / 1002 | `otp_incorrect` | no | "code not correct", attempts left |
| 400 / 1003 | `token_invalid` | no | "verification expired, request a new code" |
| 400 / 999 | `malformed` | no | declined |
| 400 / other | `unknown_bank_error` | no | generic |
| 401 / 403 | `invalid_partner` | no | generic |
| 5xx | `server_error` | **yes** | before confirm: "bank not responding"; on loan-request: needs bank check |
| unparseable 200/400 | `bad_response` | **yes** (for 200) | as above |
| network error | `network` | **yes** | as above |
| no answer in 15 s | `timeout` | **yes** | as above |

### Logging and audit

Logs: `[azania-advance] {"op","account":"•••• 1234","outcome","ms"}` only. Never the password, full account, OTP or token. Audit log: one entry per bank step (`paylater.check_user`, `paylater.otp`, `paylater.loan_request`) with brand, a pseudonymous account ref (`sha256` prefix), order number and outcome; every Finance mutation (`loan.resolve_*`, `settlement.*`, `loan.reversal_due`, CSV exports) and the order cancel (`order.status`).

## Retry safety

- The `AdvanceLoan` row is written **before** `/loan-request`, inside the order transaction. `orderId` is UNIQUE (one loan attempt per order) and `idempotencyKey` is UNIQUE (one per confirm click, generated in the browser).
- A repeated confirm with the same key returns the existing result (order link) without calling the bank. The cart is consumed in the same transaction, so a concurrent second submit cannot create a second order. The confirm button is disabled while the request runs.
- The verification token is forgotten as soon as the loan request is sent (single use).
- Network error, timeout, 5xx or unparseable reply → loan `UNKNOWN`, order stays `bank_review` with event "Needs bank check", **no automatic retry**, SMS "order saved, we are confirming", urgent Finance task `loan.unknown` (masked account + order number).
- Finance confirms with Azania and resolves on `/admin/settlements`: **Booked by Azania** (loan ID + CBS reference, optional interest/outstanding) → `COMPLETED` as if the bank had answered; **Not booked** (reason) → `FAILED`, order rejected, stock released, customer SMS.
- `check-user` and `otp-verification` can be retried by the customer (within the rate limits).

## Security controls

- Credentials server-only; https enforced; 15 s timeout; zod on every input and every bank response.
- Rate limits (PostgreSQL, hashed keys): check-user ≤ 3 per account / 15 min and ≤ 10 per IP / hour; OTP ≤ 5 per account / 15 min; loan-request ≤ 3 per account / 15 min (plus one per order by the unique key); checkout limit per phone and IP.
- Generic customer errors; the account's existence is never revealed.
- Account numbers encrypted at rest (`accountEnc`, AES-256-GCM via `@bt/db` `encrypt`), `accountLast4` for display. No NIDA, employer or salary collected for this flow.
- Bot protection: same as other checkout forms (server-side rate limits, signed order links, idempotent actions); OTP to the bank-registered phone is itself the strong factor.
- Finance pages require `advance` (view) / `advance.write` (mutations); brand scope enforced on every query.

**Asks to Azania** (network controls): IP allowlist of our egress IPs; mutual TLS or request signing (the envelope has `signature: null`); per-environment credentials; rotate `spPassword` on request.

## Settlement and reconciliation runbook

- Each `COMPLETED` loan creates a `LoanSettlement` row: `kind LOAN`, amount = loan, `dueBy = completedAt + 24 h` (client-confirmed), `batchDate` = Dar es Salaam day of completion, Saturday/Sunday rolled to Monday (**DEFAULT**, for grouping only; the 24 h due time is kept).
- `/admin/settlements` groups by batch day: "Tue 1 Dec: 5 loans · TZS 1,250,000 − reversals = net … · due by …". Per row: order, brand, masked account, loan ID, CBS ref, amount, due time, status.
- Daily: compare the Azania transfer with the batch's **net** (loans − reversals). If it matches, **Mark batch settled** with the bank transfer reference and date. Otherwise settle matching rows one by one and **Dispute** the rest with a note. Export the CSV for the bank statement file.
- The sweep marks `AWAITING` loans past `dueBy` as `OVERDUE` (red rows) and opens a Finance task `settlement.overdue`; settling closes it.

## Cancellation policy (DRAFT DEFAULT, pending client and Azania confirmation)

- **Before dispatch** (placed, confirmed, bank_review, approved, packed): staff cancel the order on Orders. The cash part is not collected (pending cash payment closed), stock returns, the loan becomes `REVERSAL_DUE`, a `REVERSAL` ledger row (negative amount) is added to the current batch and a Finance task `loan.reversal` opens. Finance nets it from the next Azania settlement or refunds Azania, then marks the reversal row **Reversed** → loan `REVERSED`.
- **Loan outcome unknown**: cancel is refused until the bank check is resolved.
- **Out for delivery**: no cancel; handle as a return after delivery.
- **After delivery**: standard returns. When the item is back, Finance opens the order (Orders) and uses **Item returned › Record return** → same reversal as above; refund the cash part if it was collected.
- **Interest on reversal**: question for Azania.

## Mock (development, tests, demo)

OTP `123456`. Accounts: `0210000581234` limit 150,000 · `0210000999999` limit 2,000,000 · `0210000777777` → `FAILED "Insufficient Balance"` · `0210000888888` → timeout (immediate, outcome unknown) · `0210000000000` inactive (1000). Interest: **MOCK ONLY** 5% of the amount per month, flat (reproduces 50,000 × 3 → 7,500). Tokens single use, 15 min; OTP 5 min, 5 attempts.

## Defaults pending confirmation

- Minimum loan TZS 10,000.
- Resend code after 60 s.
- Rate limits above.
- Weekend settlements grouped into Monday's batch (24 h due time unchanged); public holidays not rolled.
- Cancellation and reversal policy above.
- Retention of loan records: loan term + 7 years (`docs/data-retention.md`).

## Open questions for Azania

1. Interest formula (and can we get it before booking, e.g. a quote endpoint, so the customer sees interest and total before confirming?).
2. Settlement: one transfer per loan or a daily batch? Statement format and reference to match (loan ID or CBS ref)? Weekends and public holidays?
3. Reversal endpoint (cancel/refund a booked loan) and interest treatment on reversal.
4. Status-query endpoint (look up a loan by our order number or idempotency key) to resolve `UNKNOWN` automatically.
5. Idempotency key on `/loan-request` so a retry can never book twice.
6. Request signing (the `signature` field) and/or mTLS; IP allowlist.
7. Sandbox base URL and test accounts; production base URL; credential rotation.
8. Does SSO in the Azania app replace the OTP step for the mini app?
9. Do you need a merchant-side signed agreement, or is the customer's OTP-authorised loan sufficient? (We record typed signature and consents.)

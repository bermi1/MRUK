# Azania Bank Pay Later: open questions

Consolidated questions for **Azania Bank (A)** and the **client (C)**. Until answered, the app uses the default shown. Defaults live in `packages/core/src/azania-advance.ts` (marked DEFAULT).

| # | To | Question | Why it matters | Current default |
|---|---|---|---|---|
| 1 | A | What is the interest formula (rate, flat or reducing, fees, rounding), and does it vary by tenor or customer? | We show Azania's figures, but need to check them and explain them to customers and in disputes. | Display only the `interest` and `total repayment` Azania returns; no own calculation. |
| 2 | A | What is the reversal/refund process and endpoint for a cancelled or returned order? Partial reversal allowed? | Cancellations and returns cannot close without it. | DRAFT: loan marked "Reversal due"; netted from the next settlement or refunded by us manually; Finance marks it reversed. |
| 3 | A/C | Is interest charged on a reversed loan, and who bears it (customer, merchant)? | Customer copy and merchant cost. | Copy says "Azania Bank decides"; no promise made. |
| 4 | A | Is there a loan status-query endpoint (by our reference or idempotency key)? | Resolves "Needs bank check" automatically instead of by phone/email. | Finance confirms manually with Azania and resolves on `/admin/settlements`. |
| 5 | A | Do you support an idempotency key on loan-request, and for how long is it honoured? | Prevents double loans on retries/timeouts. | We send a unique key per confirm click and never auto-retry; unknown outcomes go to manual check. |
| 6 | A | Request security: signing scheme, IP allowlist, mTLS, key rotation? | Needed before production and for ASVS L2. | Mock adapter; secrets only via env; no production calls. |
| 7 | A | Sandbox base URL, credentials and test accounts (approve, decline, low limit, timeout, wrong OTP)? | E2E and UAT against the real API. | Mock adapter with scripted test accounts. |
| 8 | A | Settlement format: one transfer per batch or per loan? Net of reversals? Which reference appears on our bank statement? Batch cut-off time? | Finance reconciliation. | One net transfer per Dar es Salaam day; matched by loan ID / CBS reference. |
| 9 | A | Do weekends and public holidays roll the 24 h settlement? | Overdue alerts. | Weekends roll to Monday; public holidays not rolled. |
| 10 | A/C | Minimum (and maximum) loan amount? | Split rules and error copy. | Minimum loan 10,000 TZS; maximum = customer limit. |
| 11 | C | Can the cash remainder also be paid by card (or Azania account), not only cash? | Checkout options and reconciliation. | Cash on delivery or at showroom pickup only. |
| 12 | A | What customer data do you need from us in a dispute or complaint, and how should we send it securely? | PDPA 2022: share the minimum. | Order number, date/time, amount, tenor, last 4 digits; no full account number by email/chat. |
| 13 | A | SLA (uptime, response time), support hours, partner support and escalation contacts? | Overdue and "Needs bank check" escalation in the staff guide. | Staff guide escalation steps at 2 and 5 business days (DEFAULT); contacts blank. |
| 14 | A | Does Skywood use the same `spId` as Mr UK, or a separate one? Separate settlement accounts? | Config, reporting and settlement per brand. | One partnership, one `spId`; ledger split by brand in our system. |
| 15 | A | OTP resend rule (wait time, maximum resends)? | Checkout UX and abuse limits. | New code after 60 s. |
| 16 | A/C | Customer-facing documents: does Azania issue the loan agreement/SMS itself, or must we show/store specific terms? | Consent wording and records. | We record our consent text with timestamp; Azania's terms are referred to, not reproduced. |
| 17 | C | Returns window for Pay Later orders: same as standard (7 days, unused, original packaging)? | Draft cancellation/returns policy. | Same as standard returns. |
| 18 | C | Who approves releasing an order whose loan is resolved late (after a "Needs bank check")? | Stock and customer communication. | Finance resolves; order desk contacts the customer. |

## Conflicts in existing site copy (for the client)
Existing storefront/FAQ text predates the Partner Advance API and must be updated when Pay Later is switched on:
- Terms "3, 6 or 12 months" (`apps/web/src/lib/i18n.ts`, `apps/web/src/lib/content.ts` FAQ) vs confirmed **1, 2 or 3 months**.
- Flow "share employer details, sign the agreement, Azania reviews, notified by SMS" vs confirmed **account number + SMS code, instant approval**.
- Privacy notice (`apps/web/src/app/privacy/page.tsx`) lists NIDA, employer, check number, job title and net salary for Pay Later; the new flow collects only the account number (stored encrypted, last 4 shown).
- `docs/data-retention.md` covers the old application model; add the AdvanceLoan / LoanSettlement records.
- `packages/core/src/azania-advance.ts` refers to `docs/integrations/AZANIA-ADVANCE.md`, which does not exist.

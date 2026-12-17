# Data retention policy (PDPA 2022)

| Data | Where | Retention | Notes |
|---|---|---|---|
| Orders, order items, invoices, payments | Order, OrderItem, Invoice, Payment | 7 years | Tax law. On account deletion they are unlinked from the customer. |
| Pay Later loans (Azania Partner Advance API, web checkout and mini app) | AdvanceLoan | Loan term + 7 years (financial records; DEFAULT, confirm with client: the 7 years match orders, invoices and payments) | Only the Azania account number is collected: AES-256-GCM encrypted at rest (`accountEnc`), last 4 shown. Plus the limit and chosen term, loan ID, CBS reference, amount, bank-returned interest/total to repay/outstanding, delivery details on the order, consents and typed signature. No NIDA, employer or salary. The OTP and bank verification token are never stored (token held only in an encrypted 20-minute cookie). |
| Azania settlement ledger | LoanSettlement | 7 years (reconciliation with Azania statements) | No personal data: amounts, due times, batch day, bank transfer references. |
| Earlier Pay Later applications (before December 2026; read-only history, no longer created) | SalaryAdvanceApplication, InstalmentSchedule, Contract, storage `contracts/` | Life of plan + 7 years | NIDA, salary and account are AES-256-GCM encrypted at rest. Kept under this period and still included in the customer data export. |
| Customer profile | Customer, Address | Until deleted by the customer, or 3 years of inactivity | Self-service delete on the Account page. |
| Consent records | Customer.consentAt, Order.consentAt, Contract.consents | Same as the record they belong to | |
| Support tickets and photos | Ticket, TicketMessage, storage `tickets/` | 2 years after resolution | |
| OTP codes | OtpCode | 5-minute validity; purge after 24 hours | |
| Sessions | Session | Customer 30 days, staff 12 hours (idle timeout 30 min) | |
| Marketing sign-ups and consent | Subscriber | While subscribed; unsubscribed rows kept as a suppression record for 2 years (DEFAULT), then reduced to the brand + phone/email needed to keep honouring the opt-out | Deleted with the customer account. |
| Campaign send log | Campaign, CampaignSend | 2 years | Masked number/email and a hash only; no message body per person. |
| Loyalty points | LoyaltyLedger | Life of the account; points expire after 12 months (DEFAULT) | Deleted with the customer account. |
| Audit log | AuditLog | 7 years | No PII in diffs. |

Customers can export their data (including marketing sign-ups and loyalty points) (`/api/account/export`) and delete their account from `/[brand]/account`. Requests by phone/email are handled by support within 30 days.

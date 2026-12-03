# Pay Later by Azania Bank: staff guide (finance and stores)

For finance, order desk, store and delivery staff. Sections marked **DRAFT** wait for client and Azania Bank confirmation; **DEFAULT** means a setting we chose until told otherwise. Open questions: `docs/integrations/AZANIA-OPEN-QUESTIONS.md`.

## 1. How a Pay Later order flows

1. Customer chooses Pay Later at checkout and enters their Azania Bank account number.
2. Azania Bank sends a 6-digit SMS code (valid 5 minutes, 5 tries). After the code, the customer sees their available limit.
3. Customer picks 1, 2 or 3 months (no other terms). If the price is above the limit, the loan covers up to the limit and the rest is **cash on delivery or at showroom pickup**.
4. Azania Bank returns the interest and total repayment; the customer accepts and confirms.
5. On confirmation Azania books and disburses the loan instantly. The loan gets one of these statuses (Admin › Azania settlements, `/admin/settlements`):

| Status | Meaning | Who acts |
|---|---|---|
| Sent to bank (PENDING) | Request sent, answer not back yet | Nobody; it resolves in seconds |
| Completed | Loan made. A pack task opens (with "collect X TZS cash" if there is a cash part) | Warehouse / order desk |
| Failed | Azania declined or the request failed. Customer was told to pay another way | Nobody |
| Needs bank check (UNKNOWN) | No usable answer from Azania. We do not know if the loan exists | Finance, urgent (section 4) |
| Reversal due | Order cancelled or returned; loan amount owed back to Azania | Finance (section 6) |
| Reversed | Reversal netted or refunded | Nobody |

6. Azania collects repayments from the customer's salary. We are never involved in repayments.
7. Azania settles each completed loan to us within 24 hours.

One Azania partnership covers Mr UK and Skywood; the ledger shows the brand on each row.

## 2. Reading the settlement ledger and daily batches

Each completed loan creates a **LOAN** row (positive: Azania owes us the loan amount, due 24 h after completion). Each reversal creates a **REVERSAL** row (negative: we owe it back).

- **Batch date:** the Dar es Salaam calendar date the loan completed. Saturday and Sunday loans roll into Monday's batch. **DEFAULT:** public holidays are not rolled yet.
- **Batch totals:** Loans (owed to us), Reversals (owed to Azania), **Net** = loans minus reversals (the transfer we expect), **Open** = what is not yet marked settled.
- **Row status:** Awaiting → Settled; Awaiting → Overdue (past 24 h); any open row → Disputed if amounts do not agree.

## 3. Matching Azania's settlement to the bank statement

Daily, after the statement for the merchant account is available:

1. Open the batch for the day. Note the Net figure.
2. Find Azania's credit(s) on the statement. **DEFAULT** until Azania confirms the format: one transfer per batch, net of reversals.
3. If the credit equals the Net: mark the batch rows **Settled** and enter the statement reference in "Bank transfer ref".
4. If it does not: match line by line using the Azania loan ID / CBS reference shown on each row. Settle the rows that match; mark the rest **Disputed** with a short note (amount expected vs received). Never edit amounts.
5. Cash parts are **not** in Azania's transfer; they are reconciled with delivery/showroom cash as usual.

## 4. "Needs bank check" (UNKNOWN): exact steps

Cause: timeout, network error or unreadable reply after the customer confirmed. The loan may or may not exist at Azania. The order is saved, stock is held, and the customer was told our team will confirm.

1. Open the task "Check Pay Later loan for {order} with Azania Bank" (Finance, urgent).
2. Contact Azania's partner support (contact pending, see open questions) and give: **order number**, **date and time of confirmation**, **amount and months**, **account last 4 digits**. Never send the full account number by email or chat.
3. Ask Azania: was a loan booked for this request? If yes, ask for the loan ID / CBS reference, interest and total repayment.
4. On `/admin/settlements`, resolve the loan:
   - **Loan exists** → resolve as Completed, enter the loan ID/reference from Azania. A LOAN settlement row and a pack task are created.
   - **No loan** → resolve as Failed. Order desk calls or SMSes the customer to offer another way to pay.
5. **Never** ask the customer to "try again" while the loan is unknown: a second attempt could create two loans.
6. Cancelling is blocked until the loan is resolved, so we never reverse a loan that does not exist or forget one that does.

## 5. Collecting the cash part

- The pack task and delivery note say "collect X TZS cash on delivery" when there is a cash part. Showroom pickup: collect at the counter before handing over.
- Collect exactly the cash amount shown; it is the order total minus the loan. Do not adjust it.
- Issue the usual receipt and record the cash as collected on the order.
- If the customer cannot pay the cash part, do not hand over the item. Call the order desk; the order is then handled as a cancellation (section 6).

## 6. Cancellations and returns — DRAFT policy

- **Before dispatch** (placed, confirmed, approved, packed): order desk cancels the order. Cash is not collected. The loan moves to **Reversal due** and Finance gets the task "Reverse Pay Later loan for {order}".
- **Out for delivery:** cannot be cancelled; treat as a return after delivery.
- **After delivery:** standard returns process (current support page: unused, original packaging, 7 days). Once the item is back and checked, Finance records the return on the order (Orders › the order › "Item returned"); the loan moves to Reversal due. Refund any cash part collected to the customer.
- **Finance:** net the reversal against the next Azania settlement, or refund Azania directly (method pending Azania), then mark it **Reversed** with the reference.
- **Interest on a reversed loan** is for Azania Bank to decide. Do not promise customers anything about interest; direct them to Azania.

## 7. Overdue settlements: escalation

A row becomes **Overdue** when it is still open 24 h after the loan completed; a "Azania settlement overdue" task opens for Finance.

1. Same day: check the statement again (a late credit may be there); then email Azania partner support with the batch date, loan IDs and amounts.
2. After 2 business days overdue (**DEFAULT**): escalate to the Finance manager, who contacts Azania's relationship manager.
3. After 5 business days (**DEFAULT**): escalate to the CTO/owner; consider pausing Pay Later for the brand (Admin › Settings, audit-logged).

## 8. Customer data: do's and don'ts

**Do**
- Identify loans by order number, Azania loan ID and **last 4 digits** only (shown as •••• 1234).
- Send customers to Azania Bank for repayment, deduction and interest questions.
- Use the admin tools for everything; every change is audit-logged.

**Don't**
- Never ask a customer for their bank PIN, password, online banking login or the SMS code. Neither we nor Azania need them from staff.
- Never write a full account number anywhere: not in tickets, notes, emails, WhatsApp, spreadsheets or the "note" fields.
- Never photograph or screenshot a customer's bank app or statement.
- Never tell a customer whether a given account number exists at Azania or why the bank declined them; say "Azania Bank could not approve this; you can pay another way".
- Never retry a loan for a customer from the admin, and never create a second order while a bank check is open.

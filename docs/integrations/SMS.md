# SMS gateway (Textify)

The client's SMS provider is **Textify** (API: https://docs.textify.africa).

| `SMS_ADAPTER` | Adapter | Behaviour |
|---|---|---|
| `mock` (default) | `MockSms` | Messages go to an in-memory outbox (dev/e2e). Nothing reaches phones. |
| `textify` (`live` = old alias) | `TextifySms` | Real SMS through `POST /messages`. Needs `SMS_API_KEY`; without it every send fails with a clear error. |

**Switching to `textify` turns on every SMS the site sends**, not only campaigns: sign-in codes, order updates and support replies. Each one uses Textify credit.

The campaign builder shows the SMS credit left (or that Textify is not connected). Settings › Integrations shows the gateway as Live / Mock / Not connected.

Code: `packages/integrations/src/messaging.ts`, chosen in `apps/web/src/server/integrations.ts`. A request with no clear answer is repeated once with the same `Idempotency-Key`, so nobody is messaged or charged twice.

## Environment (per Vercel project)

| Variable | Mr UK project | Skywood project |
|---|---|---|
| `SMS_ADAPTER` | `textify` | same |
| `SMS_API_URL` | leave empty (default `https://portal.textify.africa/api/v1`) | same |
| `SMS_API_KEY` | Set in Vercel only. Never in code, docs or chat. | own key or shared |
| `SMS_SENDER_ID` | `MRUK` | `Skywood` |
| `STORE_BRAND` | `mruk` | `skywood` |

The sender ID is used when the campaign's brand matches the project's `STORE_BRAND`; otherwise (or if unset/invalid) the brand default is used (`MRUK` / `Skywood`).

## Still open

1. **MRUK** and **Skywood** must be approved sender names in the Textify portal; otherwise Textify refuses the send.
2. Delivery reports: Textify can call a signed webhook. Not wired, so "sent" means Textify accepted the message.
3. Replies ("STOP"): no inbound webhook is documented. Staff can unsubscribe people by hand.
4. Data processing terms (PDPA 2022): where Textify stores numbers and messages, and for how long.

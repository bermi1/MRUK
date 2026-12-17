# SMS gateway (Textify)

The client's SMS provider is **Textify**. We do not have their API documentation yet, so the platform runs on the `MockSms` adapter and a clearly marked `TextifySms` **stub**.

| `SMS_ADAPTER` | Adapter | Behaviour |
|---|---|---|
| `mock` (default) | `MockSms` | Messages go to an in-memory outbox (dev/e2e). Nothing reaches phones. |
| `textify` (`live` = old alias) | `TextifySms` stub | Every send fails with `Textify API details not configured`. **Do not set this in production yet**: OTP sign-in, order and ticket SMS would fail too. |

While no real adapter is connected, the admin shows **"SMS provider not connected — messages are not being delivered"** on the campaign builder and campaign pages, and Settings › Integrations shows the SMS gateway as Mock / Not connected.

Code: `packages/integrations/src/messaging.ts` (`Sms` interface, `MockSms`, `TextifySms`), chosen in `apps/web/src/server/integrations.ts`. The interface is `send(to, text, { sender })` returning `{ id }`; the live adapter must also set `live = true`.

## Environment (per Vercel project)

| Variable | Mr UK project | Skywood project |
|---|---|---|
| `SMS_ADAPTER` | `mock` until Textify is built | same |
| `SMS_API_URL` | Textify base URL | same |
| `SMS_API_KEY` | Set in Vercel only. Never in code, docs or chat. | own key or shared |
| `SMS_SENDER_ID` | `MRUK` | `Skywood` |
| `STORE_BRAND` | `mruk` | `skywood` |

The sender ID is used when the campaign's brand matches the project's `STORE_BRAND`; otherwise (or if unset/invalid) the brand default is used (`MRUK` / `Skywood`).

## What we need from Textify

1. API reference: base URL, send endpoint, request/response format, error codes.
2. Authentication method (header name, key format, IP allow-listing?) and a test/sandbox key.
3. Sender ID registration for **MRUK** and **Skywood** (TCRA approval status, lead time).
4. Bulk send: max recipients per request, rate limits (messages/second), recommended batch size.
5. Delivery reports (DLR): webhook format and signature, statuses, retry policy.
6. Inbound messages: webhook for replies, so "STOP" can call `unsubscribePhone(brand, phone)`.
7. Encoding/segments: GSM-7 and Unicode support, concatenated SMS limits, how parts are billed.
8. Pricing per segment, balance/credit API, low-balance alerts.
9. Network coverage (Vodacom, Airtel, Tigo/Yas, Halotel, TTCL) and any sending-hour restrictions.
10. Data processing terms (PDPA 2022): where numbers and messages are stored and for how long.

When these arrive: implement `TextifySms.send` (and `live = true`), add a DLR route that updates `CampaignSend.status`, wire inbound STOP, then switch `SMS_ADAPTER=textify` on staging first.

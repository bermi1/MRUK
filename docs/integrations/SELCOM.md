# Selcom Checkout integration

Code: `packages/integrations/src/selcom.ts` (not yet wired into checkout). Relay: `infra/gateway/`.

## Flow
1. `createOrder` (create-order-minimal): order id, buyer, amount (TZS), base64 webhook URL. Returns Selcom `transid`.
2. `walletPayment`: pushes a USSD prompt to the buyer's phone.
3. Selcom calls our webhook **only on SUCCESS**. Verify it with `verifyWebhook(secret, {timestamp, digest, signedFields}, body)` (HMAC-SHA256 over `transid,order_id,reference,result,resultcode,payment_status`, timing-safe) before marking the order paid.
4. `orderStatus` / `cancelOrder` for reconciliation and abandonment.

Statuses returned: `paid`, `failed`, `cancelled`, `pending`, and `poll`. **`poll` (INPROGRESS or AMBIGUOUS) means never resend the request**: wait 3 minutes (`SELCOM_POLL_FIRST_DELAY_MS`), then call `orderStatus` every 3 minutes (`SELCOM_POLL_INTERVAL_MS`). Network errors and timeouts throw `SelcomError` (outcome unknown): handle them the same way.

Requests are signed with HMAC-SHA256 (headers Authorization, Timestamp +03:00, Digest-Method, Digest, Signed-Fields). When `SELCOM_GATEWAY_URL` is set, calls go to `${SELCOM_GATEWAY_URL}/selcom<path>` with `X-Gateway-Key`.

## Environment variables (server only)
`SELCOM_BASE_URL`, `SELCOM_API_KEY`, `SELCOM_API_SECRET`, `SELCOM_VENDOR`, `SELCOM_GATEWAY_URL`, `SELCOM_GATEWAY_KEY` (placeholders in `.env.example`). Without the first four the mock is used; in production the mock is refused unless `DEMO_MODE=true` (`selcomReady` / `selcomFromEnv`). Keys, secrets and buyer phone/e-mail are never logged.

## Go-live checklist
- [ ] Gateway VM up, static IP whitelisted by Selcom (`infra/gateway/README.md`).
- [ ] `SELCOM_*` keys stored in Vercel as **Sensitive**; gateway key matches the VM.
- [ ] Webhook URL registered and reachable (HTTPS, public); handler verifies the signature and is idempotent.
- [ ] One live test transaction (small TZS amount): create, push, pay, webhook received, order marked paid, reconciled with `orderStatus`.
- [ ] A cancelled and an INPROGRESS case exercised; poller works and never resends.

## Open questions for Selcom
- Sandbox base URL and test wallets/credentials?
- Source IPs of webhook calls (for an allow-list)?
- Exact `payment_status` values and result codes beyond SUCCESS/FAIL/INPROGRESS/AMBIGUOUS?
- Is the webhook retried, and are its Timestamp/Digest/Signed-Fields sent as headers?
- Are create-order and wallet-payment idempotent on `order_id`?

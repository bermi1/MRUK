# Commerce OS admin: information architecture (proposal)

Status: **proposal for client approval** (Phase 1 of the admin IA work). Nothing here is built yet.
Inventory source: code in `apps/web/src/app/admin/(console)` plus a signed-in walk of every page and every role preset at 1440×900 on 3 Dec 2026 (screenshots: `/tmp/claude-0/ia/`, not committed).
Rule for this document: one recommendation per question. Items marked **DEFAULT** are our choice until the client says otherwise; **ASK** items are listed at the end.

## 1. Principles

1. **One place for each job.** Each job (change stock, publish a bundle, send an invoice, resolve a loan) has exactly one screen where it is done. Other screens may show the result read-only and link there.
2. **Group by the work, in the order money moves:** overview → sales → Pay Later → customers → catalogue → marketing → website → admin.
3. **One primary button per screen** (filled). Row actions are small and line-styled; rare actions go in the detail view, not the list.
4. **Keep URLs where the content stays.** Rename labels freely; add a redirect only where content moves. Permission ids stay the same (the role presets and per-person overrides in `packages/core/src/roles.ts` keep working).

## 2. Current inventory (what exists today)

Sidebar today (owner view), in order: MY WORK Dashboard, My tasks · SALES Orders, Invoices, Salary Advance, Azania settlements, Customers · CATALOGUE Products and photos, Inventory, Brands and categories · MARKETING Promotions and deals, Campaigns and loyalty, Website CMS · SYSTEM Support tickets, Reports, Pay Later loans, Settings and users.

| Page (route) | Permission | What is on it | Primary actions today |
|---|---|---|---|
| Dashboard `/admin` | dashboard | Greeting, My tasks (top), work by team, revenue 14 days, payment mix, recent orders, sales by region, new subscribers, campaigns and loyalty | 6 queue shortcuts, Take it / Mark done |
| My tasks `/admin/tasks` | dashboard | Tasks routed to me / my team / all teams | Take it, Mark done, Notification settings |
| Orders `/admin/orders` | orders (+ .write/.confirm/.dispatch, payments.approve) | 10 status tabs (incl. legacy "Bank review"), order detail with timeline | Next status step, Print note, Send invoice by WhatsApp / SMS, View invoice |
| Invoices `/admin/invoices` (+ `/new`) | invoices (+ .write) | Ledger, tabs Issued / Paid / Void | + Create invoice, Download PDF, Send by WhatsApp / SMS, Mark paid / Void |
| Salary Advance `/admin/advance` | advance (+ .write) | **Legacy** SSO + PIN applications (read-only history; no screen creates them any more); kanban Submitted / Approved / Disbursed / Repaying | Decide application, Pay Later status |
| Azania settlements `/admin/settlements` | advance (+ .write) | Needs bank check, daily batches, returns after delivery | Booked / Not booked, Mark batch settled, Settled, Dispute, Record return, CSV |
| Pay Later loans `/admin/loans` | loans | Loan KPIs, Needs attention, loans per day, aging, tenor, category, top products, all loan orders | Check with bank / Chase settlement (links to settlements), Export CSV |
| Customers `/admin/customers` (+ `/[id]`) | customers | Customer list; detail with orders, marketing preferences, points ledger | Search; adjust points (marketing.write) |
| Products and photos `/admin/products` (+ `/new`, `/[id]`) | products (+ .write) | Product list with draft badge; editor with price, **stock**, photos, features | + Add product, Edit, View live store |
| Inventory `/admin/inventory` | inventory | Stock by SKU, low-stock tab | Add / remove units per row |
| Brands and categories `/admin/catalog` | catalog (+ products.write) | Per brand: categories, sub-categories, menu, category film | Save category |
| Promotions and deals `/admin/promos` | promos (+ .write) | Hot products, **Combo deals (read-only, "Edit in CMS")**, Flash deals, Discount codes, promo KPIs | Toggle hot, delete flash, + New discount code |
| Campaigns and loyalty `/admin/marketing` (+ `/new`, `/[id]`, `/subscribers`, `/loyalty`, `/ambassadors`) | marketing (+ .write) | Campaign list (SMS / WhatsApp / email), builder with SMS segment counter, preview, test send, schedule; subscribers; loyalty members; ambassadors | + New campaign, Send now, Save draft, Send test, Export CSV, Unsubscribe, Add ambassador |
| Website CMS `/admin/cms` | cms (+ .write) | Announcement bar, hero carousel, social, About page (5 sub-blocks), **Seasonal offer, Mega menu promo card, Deals and bundles**, SEO / Open Graph | **9 separate Publish buttons** |
| Support tickets `/admin/tickets` | tickets (+ .write) | Ticket queue and thread | Send, Assign to me, status buttons, Reply on WhatsApp |
| Reports `/admin/reports` | reports | Sales by brand, category, top products, region | Date range, Export CSV, Print / PDF |
| Settings and users `/admin/settings` | settings, or paylater.toggle (switch only) | Pay Later switch, admin users, integrations status, staff notifications, security, roles and permissions, audit log | Turn on/off, Save notifications, Save security |
| My account `/admin/account`, Search `/admin/search`, Delivery note print | any staff | Not in the sidebar | — |

Role presets today (sidebar items seen): Admin and Management 17 · Marketing 6 · Finance 10 · Order desk 6 · Storekeeper 4 · Store control 6 · IT and website 4 · Client support 5.

## 3. Duplicates, overlaps and legacy found

| # | Problem | Decision |
|---|---|---|
| D1 | **Stock is changed in two places**: the product editor's Stock field and Inventory's Add / remove units. | Quantities change only on **Stock** (with a reason, audited). Product editor shows stock read-only with a link; initial stock is set once when a product is created. |
| D2 | **Bundles in two places**: CMS "Deals and bundles" (edit) and Promotions "Combo deals" (read-only with "Edit in CMS"). | Bundles are marketing: edited in **Marketing › Promotions › Bundles** only. Removed from CMS. |
| D3 | **Offers inside the CMS**: "Seasonal offer" and "Mega menu promo card" are offers, not site content. | Move to **Marketing › Promotions**. The CMS keeps only site content. |
| D4 | **Three Pay Later screens**: Salary Advance (legacy), Azania settlements, Pay Later loans; Loans "Needs attention" repeats the settlements queue (bank check, overdue, reversal). Pay Later sits at the bottom of the sidebar. | One **Pay Later** group directly after Sales: **Loans** (list + KPIs, read-only) and **Settlements** (every Pay Later action). Loans shows a one-line "N need action → Settlements" banner instead of its own queue. Charts move to Reports. Salary Advance leaves the sidebar (see L1). |
| D5 | **Dashboard repeats Reports**: revenue chart, payment mix, sales by region. | Dashboard = today's work only (my tasks, queue counts, KPI strip). Charts live in **Reports**, which gains a **Pay Later** tab (from Loans) and a **Marketing** tab (subscribers, campaign results). |
| D6 | **Loyalty listed twice**: Marketing › Loyalty members and the points ledger on each customer. | Loyalty becomes a filter/tab on **Customers** ("Loyalty members"); points are adjusted on the customer only. |
| D7 | **Ambassadors are discount codes** (`Ambassador.code` = `DiscountCode.code`) but live under Campaigns. | Ambassadors become a tab of **Discount codes**. |
| D8 | **Invoice sending in two places**: Orders (Send invoice by WhatsApp / SMS) and Invoices list. | Sending stays on the **order** (Order desk's job). Invoices is Finance's ledger: Create, Download, Mark paid / Void. |
| D9 | **Pay Later switch reachable via Settings, status repeated** on Dashboard, Salary Advance and the sidebar widget. | Switch only in **Settings › Pay Later**; the sidebar widget becomes a link to it. Status pills elsewhere stay read-only. |
| D10 | **"Brands and categories" edits only categories**; brand facts (WhatsApp number, support email) have no admin screen. | Rename to **Categories**. Brand contact and messaging details move to **Settings › Brands and messaging** (new). |
| D11 | **CMS has 9 Publish buttons on one long page.** | Site content gets tabs (Home · About · Social and SEO), one Publish per tab. |
| L1 | **Legacy**: `/admin/advance` (SSO + PIN Salary Advance) is fed only by the mini app until it moves to the Partner Advance API (`docs/integrations/AZANIA-ADVANCE.md`). The Orders tab "Bank review" belongs to the same flow. | Remove from the sidebar. While the mini app still uses it, show it as a tab **Loans › Mini app applications** (only when there are open applications); hide the "Bank review" order tab when empty. Delete both when the mini app migrates. |
| L2 | Settlements uses the `advance` permission, labelled "Salary Advance". | Keep the id; relabel to "Pay Later settlements" in the permission editor. |

## 4. Proposed sidebar (in order)

| Group | Item | Route | Icon | Permission | Badge |
|---|---|---|---|---|---|
| **OVERVIEW** | Dashboard | `/admin` | dash | dashboard | — |
| | My tasks | `/admin/tasks` | task | dashboard | my open tasks |
| | Reports | `/admin/reports` | rep | reports | — |
| **SALES** | Orders | `/admin/orders` | orders | orders | new orders |
| | Invoices | `/admin/invoices` | invoice | invoices | — |
| **PAY LATER** | Loans | `/admin/loans` | adv | loans | — |
| | Settlements | `/admin/settlements` | bank (new) | advance | needs action (bank check + overdue + reversal) |
| **CUSTOMERS** | Customers | `/admin/customers` | cust | customers | — |
| | Support tickets | `/admin/tickets` | tk | tickets | open tickets |
| **CATALOGUE** | Products | `/admin/products` | prod | products | drafts |
| | Stock | `/admin/inventory` | inv | inventory | low stock |
| | Categories | `/admin/catalog` | cat | catalog | — |
| **MARKETING** | Promotions | `/admin/promos` | promo | promos | — |
| | Discount codes | `/admin/promos/codes` (new) | tag (new) | promos | — |
| | Bulk SMS and campaigns | `/admin/marketing` | mkt | marketing | scheduled |
| **WEBSITE** | Site content | `/admin/cms` | cms | cms | — |
| **ADMIN** | Settings | `/admin/settings` | set | settings (or paylater.toggle: Pay Later tab only) | — |

17 items, as today, but each now does one job. Groups with no visible item are hidden (existing behaviour).

Inside each item (tabs, one row, left to right):
- **Promotions**: Featured products (was Hot products) · Flash deals · Bundles · Seasonal offer and menu card. Primary: **+ New flash deal** (on Flash deals), **Publish** (on Bundles / Seasonal).
- **Discount codes**: Codes · Ambassadors. Redirect `/admin/marketing/ambassadors` → `/admin/promos/ambassadors`.
- **Bulk SMS and campaigns**: Campaigns · Audience (was Subscribers). Redirect `/admin/marketing/loyalty` → `/admin/customers?view=loyalty`.
- **Customers**: All · Loyalty members.
- **Loans**: All loans · Mini app applications (legacy, only while open applications exist).
- **Reports**: Sales · Pay Later · Marketing.
- **Site content**: Home (announcement bar, hero carousel) · About · Social and SEO.
- **Settings**: Staff and roles · Brands and messaging (new) · Pay Later · Notifications · Integrations · Security · Audit log.

## 5. Role-by-role view (presets)

Everyone lands on **Dashboard**; its first panel is that role's queue (existing role widgets).

| Preset | Sees (in order) | First thing on the dashboard |
|---|---|---|
| Admin, Management | All 17 | My tasks + all team queues |
| Marketing | Dashboard, My tasks, Reports · Customers · Promotions, Discount codes, Bulk SMS and campaigns | Scheduled campaigns, new subscribers, opt-outs |
| Finance | Dashboard, My tasks, Reports · Orders, Invoices · Loans, Settlements · Customers, Support tickets | Payments to approve, Pay Later needs action, unpaid invoices |
| Order desk | Dashboard, My tasks · Orders, Invoices · Customers, Support tickets | New orders to call |
| Storekeeper | Dashboard, My tasks · Orders · Stock | Orders cleared to dispatch, low stock |
| Store control | Dashboard, My tasks · Orders · Products, Stock, Categories | Drafts needing price or photos, low stock |
| IT and website | Dashboard, My tasks · Products (read-only) · Site content | Last published content per brand |
| Client support | Dashboard, My tasks · Orders · Customers, Support tickets | Open tickets assigned to me |

Per-person grants and removals (Settings › Staff and roles) add or remove items through the same permission ids; no change needed.

## 6. Per-screen action rules (one primary each)

| Screen | Primary (filled) | Secondary (line / row) | Removed from this screen |
|---|---|---|---|
| Dashboard | none (queue chips are links) | Take it, Mark done | Charts (→ Reports) |
| My tasks | none | Take it, Mark done | — |
| Reports | Export CSV | Print / PDF, date range | — |
| Orders (detail) | the next status step (one button, label from the state machine) | Print delivery note; Send invoice (WhatsApp / SMS) under "Send" | — |
| Invoices | + Create invoice (invoices.write) | Download PDF; Mark paid / Void in detail | Send by WhatsApp / SMS (→ order) |
| Loans | none | Export CSV, filters | Needs attention actions (→ Settlements), charts (→ Reports) |
| Settlements | Mark batch settled (per batch) | Booked by Azania / Not booked (bank check), Settled, Dispute, Record return, CSV | — |
| Customers | none | Search; detail: adjust points, export / delete data (PDPA) | — |
| Support tickets | Send reply | Assign to me, status, Reply on WhatsApp | — |
| Products | + Add product | Edit; editor: Save | Stock field edits (→ Stock) |
| Stock | Receive stock (per row: units + reason) | Low-stock tab | — |
| Categories | Save (per category) | — | — |
| Promotions | + New flash deal / Publish (per tab) | Feature toggle | "Edit in CMS" link |
| Discount codes | + New discount code / + Add ambassador (per tab) | Pause / activate, delete | — |
| Bulk SMS and campaigns | + New bulk SMS | Campaign rows; builder: Send now or Schedule (one button, by whether a time is set), Save draft, Send test | — |
| Site content | Publish (per tab) | View live store | Offers and bundles (→ Promotions) |
| Settings | Save (per tab) | Turn Pay Later on / off | — |

## 7. Bulk SMS

Most of the engine already exists (`Campaign`, `CampaignSend`, `Subscriber`, `server/marketing.ts`, `smsSegments()` in `packages/core/src/marketing.ts`, cron `/api/cron/campaigns`, docs in `docs/marketing.md`). Phase 2 makes it the named, SMS-first feature and closes the gaps.

**Screens**
- **List** `/admin/marketing` (title "Bulk SMS and campaigns"): status tabs All / Draft / Scheduled / Sending / Sent / Cancelled; columns: name, brand, channel, audience size, sent / failed / opted out, date. Primary: **+ New bulk SMS** (opens the builder with channel SMS; WhatsApp and email stay available as a channel choice).
- **Builder** `/admin/marketing/new`: 1 Brand → 2 Audience (Subscribers / Customers / Both; filters that exist today: bought category, no order in N days, minimum orders, loyalty tier) with a **live count of reachable people after opt-outs** → 3 Message with `{name}` `{code}`, live **characters · SMS parts · GSM or Unicode · characters left**, counted on the final text including brand prefix and "Reply STOP" → 4 Preview (phone mock-up) and **Send test** to own number → 5 **Schedule** (date/time, EAT) or **Send now** with a confirm stating "N people × P parts = T SMS".
- **Detail** `/admin/marketing/[id]`: message, audience snapshot, stats, **delivery log** (masked number, status, error), Cancel while scheduled.
- **Audience** tab: subscribers with SMS / WhatsApp / email opt-in, source, consent date; Export CSV; Unsubscribe.

**Consent and opt-out (PDPA 2022)**
- Recipients: subscribers with `smsOptIn` and `consentAt`, plus customers under the soft opt-in rule (`MARKETING_DEFAULTS.customersSoftOptIn`, **DEFAULT on, ASK**). `Subscriber.unsubscribedAt` (suppression list) always wins; deleted customers (`deletedAt`) never receive.
- Every SMS ends with the brand name and "Reply STOP to opt out" (already appended); counted in the segment total.
- **New**: inbound STOP webhook `POST /api/webhooks/sms/inbound` → `unsubscribePhone(brand, phone)` (already written, not wired). Verified with a shared secret header; mock adapter exposes a test hook for e2e.
- **New DEFAULT (ASK)**: send window 08:00–20:00 EAT; a "Send now" outside it is queued to 08:00.

**Data model**: no new tables. Add `Campaign.senderId String @default("")` (snapshot of the sender ID used). Per-brand SMS sender ID lives in Settings › Brands and messaging (`Setting` key `messaging.<brand>`).

**Env / config** (`.env.example`, placeholders only): `SMS_ADAPTER=mock|live`, `SMS_API_URL`, `SMS_API_KEY`, `SMS_INBOUND_SECRET` (new). `SMS_SENDER_ID` remains the fallback when a brand has none. Live adapter is added to `packages/integrations/src/messaging.ts` behind the existing `Sms` interface once the provider is named.

**Mock**: `MockSms` keeps the in-memory outbox (dev OTP display and e2e); the integrations card in Settings shows "Mock". Production without credentials refuses to send campaigns (same rule as the bank mock) and says so on the builder.

**Rate limits** (existing `RateLimit` table): test sends 10 per staff per hour; campaign sends / schedules 10 per staff per hour; gateway pacing stays 50 per chunk, 150 ms pause, 1,000 per run.

**Audit**: create, edit, schedule, send, cancel, test send, unsubscribe and export each write `AuditLog` (actor, campaign id, counts; never numbers or message text with PII).

**Permissions**: `marketing` view, `marketing.write` send (unchanged).

## 8. WhatsApp order notifications

**Settings › Brands and messaging** (new tab, `settings` permission, per brand):
- **WhatsApp business number** (E.164, +255 validation). Stored on `Brand.whatsapp` (already used for the storefront chat links, so one number serves both). **ASK** if the API number differs from the chat number.
- **Send order updates on WhatsApp**: on / off per brand (**DEFAULT off** until credentials and templates are live).
- **SMS sender ID** (see §7).
- Read-only status: adapter Mock / Live, templates configured yes / no.

**Customer consent**
- Checkout gets an optional tick, unticked by default: "Send my order updates on WhatsApp" (en + sw). Stored as `Order.whatsappUpdates Boolean @default(false)` and `Order.whatsappConsentAt DateTime?`.
- SMS order updates continue as today (service messages needed to deliver the order; no marketing content).
- Replying STOP on WhatsApp sets `Customer.whatsappOptOutAt` and stops WhatsApp updates on all that customer's orders; SMS continues.

**Events** (exactly the events that already send an SMS, same wording from `server/orders.ts` and `server/azania-advance.ts`; no new copy):

| Event | Today (SMS) | WhatsApp |
|---|---|---|
| Order received (placed) | yes | yes |
| Order confirmed (invoice total) | yes | yes |
| Payment received / cleared for dispatch | yes | yes |
| Packed | yes | no (**DEFAULT**, keeps WhatsApp to milestones) |
| Out for delivery | yes | yes |
| Delivered | yes | yes |
| Cancelled | yes | yes |
| Pay Later saved, confirming with Azania (needs bank check) | yes | yes |
| Pay Later not completed, order cancelled | yes | yes |

Rules: WhatsApp is sent in addition to SMS, never instead; a WhatsApp failure never blocks the order or the SMS. Messages contain order number, amount and status only, never account digits.

**Data model**: `Order.whatsappUpdates`, `Order.whatsappConsentAt`, `Customer.whatsappOptOutAt`, and a new `OrderNotification` (`orderId`, `event`, `channel` sms|whatsapp, `status` sent|failed|skipped, `providerId`, `error` digits stripped, `at`; unique `orderId+event+channel`) for idempotency and a "Messages" list on the order timeline.

**Code**: replace `notifyCustomer(phone, text)` call sites with `notifyOrder(order, event)` in `apps/web/src/server/notifications.ts` (new), which checks the brand switch, consent and opt-out, writes `OrderNotification`, then calls `integrations.sms` / `integrations.whatsapp`.

**WhatsApp templates**: business-initiated WhatsApp messages need Meta-approved templates. One template per event, names in `Setting` key `whatsapp.templates` (mapping event → template name + language en / sw). Mock sends the plain text.

**Env** (`.env.example`, placeholders): `WHATSAPP_ADAPTER=mock|live`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID_MRUK`, `WHATSAPP_PHONE_ID_SKYWOOD` (replace the single `WHATSAPP_PHONE_ID`), `WHATSAPP_APP_SECRET` (webhook signature), `WHATSAPP_VERIFY_TOKEN`. Inbound webhook `GET|POST /api/webhooks/whatsapp` (verify token; `X-Hub-Signature-256` check) for delivery status and STOP.

**Mock**: `MockWhatsApp` outbox; e2e asserts an order with the tick receives WhatsApp at placed / dispatched / delivered and one without receives SMS only.

**Rate limits**: one message per order per event per channel (unique key); provider pacing in the live adapter; resend from the order limited to 3 per order per hour.

**Audit**: settings changes (number, switch, templates) and staff "Resend" are audit-logged; automatic sends are recorded in `OrderNotification`, not the audit log. No phone numbers or bodies in logs.

## 9. Phase 2 build order

1. Sidebar regroup, renames, icons (bank, tag), badges, redirects (layout + `TITLES`).
2. Promotions tabs (move Seasonal offer, Mega menu card, Bundles from CMS); Discount codes + Ambassadors; CMS tabs.
3. Stock single source (D1), Invoices send removal (D8), Loans banner + Reports tabs (D4, D5), Loyalty on Customers (D6).
4. Settings › Brands and messaging; WhatsApp order notifications.
5. Bulk SMS gaps (inbound STOP, send window, sender ID, rate limits, audit).
6. Update e2e specs that use moved items (admin-cms, admin-marketing, ambassadors, admin-loans, stock-and-promo, staff-permissions) and the staff guide links.

## 10. Questions for the client (ASK)

1. **Soft opt-in**: may customers who bought receive marketing SMS unless they opt out (current DEFAULT), or only explicit subscribers?
2. **Send window** for bulk SMS: 08:00–20:00 EAT acceptable?
3. **SMS provider and sender IDs** ("MRUK", "SKYWOOD"?) and whether they are registered.
4. **WhatsApp**: is the business API number the same as the storefront chat number per brand? One Meta Business account for both brands? Who registers the templates?
5. **Returns**: today only Pay Later returns are recorded (Settlements). Do you want a general Returns screen for cash/card orders? (Not built; it needs your return rules.)
6. **Mini app**: may we retire Salary Advance (`/admin/advance`) once the mini app moves to the Partner Advance API?

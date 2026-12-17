# Commerce OS staff training videos

Six short how-to videos, one per department. 1920x1080, H.264 MP4, English captions, an English voice-over (offline neural voice Kokoro `af_heart`, normalised to about -16 LUFS), and a soft background pad that lowers under the voice. Where a spoken line is longer than the screen action, the last frame is held so the voice is never rushed. Each has a title card with the agenda, on-screen step captions, a highlight on the key control, and a closing card. Each poster PNG is the title card.

All videos were recorded on the local demo build (demo data). Phone numbers are masked in the recordings. Demo changes made while recording were undone.

| # | Video | Length | Poster | What it covers |
|---|---|---|---|---|
| 01 | [Management and Admin](01-management.mp4) | 1:29 | [png](01-management.png) | Dashboard overview, inviting staff by link (Settings and users, "+ Invite by link", one use, revoke), assigning role packs, the audit log. |
| 02 | [Sales and Orders](02-sales-orders.mp4) | 1:21 | [png](02-sales-orders.png) | Order queues, finding an order, order detail and timeline, status steps (Confirm, Paid, Dispatched, Delivered), customer order tracking on the store. |
| 03 | [Finance](03-finance.mp4) | 1:41 | [png](03-finance.png) | Pay Later loans needing attention, a loan order (Azania loan, cash balance at delivery or pickup, loan ID and CBS reference, total to repay with interest), Azania settlements, invoices, reports. |
| 04 | [Warehouse and Stock](04-warehouse-stock.mp4) | 1:44 | [png](04-warehouse-stock.png) | Storekeeper tasks, inventory and stock changes (add and correct), dispatch queue; Store control: product edit and photo upload. |
| 05 | [Marketing](05-marketing.mp4) | 2:14 | [png](05-marketing.png) | Promotions and discount codes, bulk SMS from pasted or CSV numbers, consent tick, send window 08:00 to 20:00 EAT, live hero edit in the CMS, Christmas theme switch. |
| 06 | [Customer Support](06-customer-support.mp4) | 1:20 | [png](06-customer-support.png) | Ticket list and filters, opening a ticket, looking up the customer's order, replying or adding an internal note, status buttons, WhatsApp reply. |

## Notes on roles
- Videos follow the real role packs in `packages/core/src/roles.ts`: Admin, Management, Marketing, Finance, Order desk, Storekeeper, Store control, IT and website, Client support.
- Marketing (05) shows three people because access is split: the Marketing pack does promotions and SMS; the Website CMS needs the IT and website pack; the Christmas theme switch is in Settings and users (Admin).
- Warehouse (04) shows the Storekeeper pack (inventory, dispatch) and then Store control (product edit and photos).

## What is not shown
- Order desk "Confirm order and create invoice" and Storekeeper "Dispatch" are shown but not pressed, because they text the customer and create invoices.
- Bulk SMS is not sent: the video stops after the consent tick and the send-window note.
- Product edits and the demo photo are not saved.

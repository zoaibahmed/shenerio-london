# SHENERIO commerce audit and repair

7 December 2026 · Local implementation and isolated QA

The Admin workspace now opens with a separate UK and Bangladesh summary and a task list linked to the correct market and screen. Orders show the next applicable step, and the inventory movement view records which batch changed and why. The storefront keeps its existing design. Checkout saves the bag and explains availability if there is no active payment method.

## Architecture and verification map

API paths below are relative to `/api/v1`. The browser calls the NestJS API through the typed request client. The API enforces market and role access before reading records. Checkout calculates all amounts server-side and uses a MongoDB transaction for reservations and order creation. Order updates, stock changes and their audit events are written together.

| Workflow | Screen and API | Service and records | Expected and observed result |
| --- | --- | --- | --- |
| Market catalogue and pricing | Shop and product detail → `GET /products` and `GET /products/:id`. Admin → `PATCH /admin/markets/:market/products/:id/price` and `/listing` | Commerce controller and `MarketService` · `products`, `market_products`, `audit_logs` | The UK browser displayed the approved £24.90 serum price. Publishing a hidden local listing removed it from the local catalogue and prevented direct discovery. The other market stayed available. A market with missing local prices blocked checkout. |
| Receiving and inventory | Admin → `POST /admin/markets/:market/receipts`, `POST /admin/markets/:market/lots/:id/adjust`, `GET /admin/markets/:market/inventory-history` | `MarketService` · `market_stock_lots`, `market_warehouses`, `inventory_events`, `audit_logs` | The same receipt submitted twice changed stock once. A changed payload for the same receipt key was rejected. The inventory history disclosed actual batch-level entries. Scope denials passed. |
| Bag and checkout | Checkout → `/checkout/options`, `/cart`, `/cart/items`, `/checkout/quote`, `/checkout` | `BagService`, checkout controller and policy · `carts`, `market_products`, `market_stock_lots`, `orders`, `inventory_events` | UK card and Bangladesh COD completed in isolated QA. The browser removed the UK price after switching a bag to Bangladesh when a local price was missing. Two concurrent orders for one remaining unit produced one order with no negative stock. An isolated API with checkout disabled showed Customer Care and no test payment buttons. |
| Hosted cards and refunds | Hosted payment service and `POST /payment-events/:market/:provider` | `PaymentsService` · `orders`, `verified_payment_events`, `verified_refund_receipts`, `order_returns`, `order_events` | A provider-contract test verified eligible hold expiry, stock release and manual review of a late signed payment. A signed partial refund was applied once. Real provider connectivity and charges were outside this test. |
| Order, packing and delivery | Admin → `GET/PATCH /admin/markets/:market/orders/:id`, `GET .../picking` and `GET .../delivery-address`. Account and guest tracking show order state. | `OrderManagementService`, `MarketService` and returns controller · `orders`, `order_events`, `inventory_events`, `audit_logs` | A picking list identified the reserved lot. Dispatch deducted the physical unit once. Attempted delivery preserved stock and did not mark payment as collected. Verified delivery required evidence, and the browser order dialog restored focus to the triggering control. |
| COD reconciliation | Payment methods → Cash on delivery → `GET /admin/markets/BD/reconciliation`, `POST /admin/markets/BD/orders/:id/collection` | `OrderManagementService` · `orders`, `sandbox_cod_receipts`, `order_events`, `audit_logs` | Isolated COD stayed unpaid from order placement through delivery. A short collection was recorded as an exception, and exact settlement in the order currency was then recorded separately. Duplicate proof and role denials were checked. Live COD reconciliation remains disabled pending merchant activation. |
| Cancellation, return and refund | Account → `POST /orders/:id/returns`. Guest → `POST /guest-orders/access` and `/guest-orders/requests`. Admin → `/admin/markets/:market/returns` and `POST .../:id/action` | Returns controller and `MarketService` · `order_returns`, `orders`, `market_stock_lots`, `inventory_events`, `audit_logs` | The browser submitted and then displayed a guest cancellation request. The API proved stock releases once before dispatch. A delivered return went through inspection and quarantine, then a verified stock adjustment. Refund approval and settlement are separate. |
| Market support and privacy | Contact and Admin enquiries → `/admin/markets/:market/enquiries` and `PATCH .../:id/order-link` | Support and market controllers · `enquiries`, `orders`, `audit_logs` | A staff member with the scoped capability could link an order after re-verification and contact matching. Cross-market and mismatch attempts were rejected. Chat operates through the existing support conversation workflow. |
| Staff and launch readiness | Admin → `/admin/staff`, `/admin/markets/staff/:id`, `/admin/markets/:market/launch-readiness` | Staff controller, market permissions and `MarketService` · users, staff assignments, settings and `audit_logs` | Platform regression checks verified profile protection, logout, OTP and reset security. Market checkout checks proved action and country denials. Launch readiness named missing commercial and operational configuration for both markets. |
| Dashboards and reporting | Admin → `/admin/markets`, `/admin/markets/:market`, Analytics → `/admin/analytics` | `MarketService` and analytics controller · `orders`, `order_returns`, `market_stock_lots`, `enquiries`, `audit_logs` | Work rows link to the relevant market. UK and Bangladesh retain their own currency and local day. Sandbox orders do not contribute to confirmed sales. Operational test counts appear only in an eligible isolated workspace. |
| Notifications | Transactional queue → configured order sender | `OrderNotifications` · `order_notification_jobs` | Isolated capture was checked for placement, confirmation, dispatch, delivery and refund. Actual inbox delivery and SMS require separate configuration and verification. |

Source links are available in the [checkout controller](../../backend/src/commerce/checkout.controller.ts), [market controller](../../backend/src/commerce/market.controller.ts), [market service](../../backend/src/commerce/market.service.ts), [order management service](../../backend/src/commerce/order-management.service.ts), [payment service](../../backend/src/commerce/payments.service.ts), [returns controller](../../backend/src/commerce/returns.controller.ts), [Admin workspace](../../app/src/pages/Admin.tsx), [checkout](../../app/src/pages/Checkout.tsx) and [market order drawer](../../app/src/pages/AdminOrders.tsx).

## Stock, order and payment rules

- The planned opening allocations are 1,500 serum units and 2,500 cream units with the dates in the client brief. An allocation by itself cannot make stock sellable. An eligible physical receipt records market, warehouse and expiry. Available stock subtracts reservations and quarantine from eligible physical stock. Pricing, visibility and warehouse state are rechecked in the checkout transaction.
- A placed order reserves eligible stock. Pre-dispatch cancellation releases the reservation once. Dispatch removes the reserved units from physical stock. A delivery attempt or delivery confirmation does not touch inventory again. Receiving an item for return requires inspection before it becomes sellable. Product and order records predating the batch ledger retain their legacy history.
- Modern fulfilment goes from placed to packing to dispatched to delivered. Eligible unpaid non-COD orders cannot dispatch. Failed delivery attempts and other carrier evidence stay separate from collection and fulfilment. Cancellation is available before dispatch where the backend permits it. After dispatch, the customer can request review through the returns process.
- A hosted payment hold expires through the worker only for eligible pending, unpaid or failed card or bank orders with an explicit expiry. Expiry cancels the order and releases the reservation in one transaction. Late signed capture requires review. Refund approval reserves the refundable amount, and only verified settlement updates live payment totals.
- Returns proceed through requested, authorised, received and inspected when each action is eligible. Dispositions are sellable, damaged or quarantine. Approval is optional and pending settlement remains visible. A case for a pre-dispatch cancellation can close once the order is actually cancelled.

## Market and staff access

| Role | Access within the assigned market |
| --- | --- |
| Owner | Both markets, assignments, sensitive configuration and approval, with fresh confirmation where required |
| Operations | Orders, delivery, returns, stock, receiving, warehouse maintenance, limited support read |
| Inventory | Stock read, receipt and adjustments, read-only shipping configuration |
| Products | Catalogue and authorised price changes |
| Orders | Fulfilment, dispatch, address when authorised, return handling |
| Support | Masked customers, scoped enquiries and order context, verified enquiry links |
| Finance | Order and payment reads, COD reconciliation, refund capabilities subject to owner approval for live orders |
| Marketing | Market promotions |
| Developer | Market status |

Assignments are additive within one market and independent between UK and Bangladesh. The permission definitions and scoped routes are enforced server-side. [Permission source](../../backend/src/auth/market-permissions.ts)

## Isolated database evidence

| Observation | Before | After |
| --- | --- | --- |
| Bangladesh receipt and order | 10 on hand, 0 reserved after receipt | 10 on hand, 1 reserved after order |
| Dispatch and delivery | 10 on hand, 1 reserved | 9 on hand, 0 reserved. Delivery did not make a second deduction. |
| Verified return movement | 9 on hand after delivery | 10 on hand, 0 reserved after inspection and verified release |
| Hosted payment expiry | 2 on hand, 2 reserved | 2 on hand, 0 reserved. The late capture was sent to review. |
| Verified partial refund | 12,500 minor units approved in the isolated provider-contract test | 12,500 settled. Replay applied no additional refund. |

The Bangladesh amount in the automated fixture is synthetic and carries no approved pricing, rates or settlement terms. Only loopback test databases were used for these writes. The exact assertions are in [market checkout integration tests](../../backend/test/phase3-checkout.cjs) and [concurrency tests](../../backend/test/concurrency.cjs).

## Admin design and browser evidence

| View | Before | After |
| --- | --- | --- |
| Desktop overview | [1440 px baseline](commerce-audit/admin-before-1440.png) | [1440 px workspace](commerce-audit/admin-after-1440.png) |
| Phone overview | [390 px baseline](commerce-audit/admin-before-390.png) | [390 px workspace](commerce-audit/admin-after-390.png) |

The old overview used two similar metric grids. The new one keeps three day-to-day indicators under each market's sales, then prioritises actions by queue. Navigation groups, contextual order steps, clearer form states and quieter surfaces carry through the shared Admin shell. Motion is limited to short interface transitions and suppressed for reduced-motion preferences. See the [owner operating guide](SHENERIO_OWNER_OPERATING_GUIDE.md) for screenshots of orders, delivery, payments, stock and returns.

The Vite report changed the Admin entry from approximately 643 kB to 127 kB minified. Order management, returns, catalogue tools, staff, settings and other panels load on demand. The Analytics chart chunk is approximately 408 kB. These are bundle measurements. Production network and device timings were outside the scope of the local measurements.

## Verification

- Frontend TypeScript, ESLint, Vite production build and 39 content and validation tests passed. Backend TypeScript build and ESLint passed.
- The isolated backend regression suite passed pricing, registration, login, product and stock operations, support and customer data, cancellation, checkout concurrency and moderation. Dedicated OTP, password recovery and staff market-security suites passed.
- The market checkout integration suite passed on the compiled API backed by a local MongoDB replica set. It covered receipt idempotency, market visibility, reservations and stock movements, delivery evidence, COD discrepancies and collection, returns, signed provider-contract events and market permissions.
- Chromium exercised the Admin overview at 1440, 1280, 1024, 768, 390 and 375 px, the checkout and related workflows at their listed sizes, keyboard closing and focus restoration in the order drawer, and reduced-motion behaviour. The script checks horizontal overflow, browser runtime errors and scoped Axe violations. [Browser QA source](../../app/scripts/backend-completion-browser-qa.mjs)
- The local non-isolated API health check returned `ok` with a connected database. All transactional QA and browser fixture operations used isolated local data. A private local browser instance with review controls disabled verified the normal checkout and Admin presentation. Remote staging and real merchant acceptance testing were outside this run.

## Files changed in this pass

- Admin shell, styling and screens under `app/src/pages` · `Admin.tsx`, `AdminSoftWorkspace.css`, `AdminMarkets.tsx`, `AdminMarketDelivery.tsx`, `MarketRecords.tsx`, `AdminOrders.tsx`, `AdminReturns.tsx`, `AdminStoreOperations.tsx`.
- Customer screens under `app/src/pages` · `Checkout.tsx`, `GuestOrder.tsx`, `Account.tsx`.
- Commerce backend under `backend/src/commerce` · `market.service.ts`, `market.controller.ts`, `checkout.controller.ts`, `commerce.controller.ts`, `order-management.service.ts`, `payments.service.ts`, `returns.controller.ts`.
- Evidence and QA · `backend/test/phase3-checkout.cjs`, `app/scripts/backend-completion-browser-qa.mjs`, this report, the owner operating guide and captures alongside them.

## Remaining launch and implementation items

- Merchant approval, provider choice, credentials, signing/verification and a real reconciliation rehearsal for each market. UK transfer needs approved bank instructions and a verified collection process. Bangladesh COD needs its signed collection agreement, responsibilities, approved fees and a live receipt source. The unfinished live settlement workflows remain disabled.
- Approved Bangladesh prices in BDT and local commercial rules. Both markets still need approved delivery areas, services, rates, estimated delivery windows, courier contacts and operational ownership. Tax, VAT, duties, returns, cancellation and other policy content require owner review and sign-off.
- Verified support and notification senders, production email and any SMS provider, final customer-facing content and launch sign-off. The console includes real enquiries and existing support chat. A durable chat-to-order association and an Admin notification retry/review console remain outstanding.
- Batch-level incoming purchase orders, partial/multi-parcel fulfilment, short-pick and replacement workflows, enterprise warehouse transfers, payout and chargeback tooling, and operational restore rehearsals remain incomplete. The current picker reports verified existing reservations and supports the active single-order workflow.
- No public deployment, push, live payments or shipping activation was performed.

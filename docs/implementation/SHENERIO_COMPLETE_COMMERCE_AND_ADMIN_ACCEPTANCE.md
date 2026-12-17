# SHENERIO commerce and Admin acceptance

## Stage 1 operational workspace · 9 December 2026

The Admin dashboard now groups current work by fulfilment and customer care, inventory and returns, and finance and approvals. Each active queue opens the matching country, page and filter. The owner can compare GBP and BDT summaries, review each market's launch requirements and reach Staff & permissions from All markets. The UK operations view prioritises packing, dispatch, delivery exceptions and stock. The Bangladesh finance view prioritises payment verification, COD reconciliation and refund decisions. The restricted developer view exposes assigned-market setup. Fees, prices and external connections require existing approved configuration.

Counts come from existing order, stock, return, enquiry and promotion records. The count at the top of Work to review measures active queues, since the same order can require both payment verification and online payment. Confirmed sales exclude sandbox transactions. Opening receipts count catalogue products with a planned allocation and zero recorded receipts. No available stock counts published products with a recorded receipt and zero units available for dispatch. Expiry review counts products with verified batches already expired or expiring within 90 days. The inventory view shows the matching number of batches for each product.

Staff can be invited or reassigned by the owner using a country selector, role descriptions and an effective-access preview. Cancelling edits offers a keep/discard choice, and closing the drawer returns focus to the initiating action. Existing password confirmation, staff MFA, backend role checks and session revocation still apply. First-use guidance links stock and shipping setup to Warehouses and explains the sequence needed to activate a payment provider.

[Previous All markets layout](admin-acceptance/after/all-dashboard.png) · [Owner desktop](admin-acceptance/stage-1/owner-1440.png) · [Owner tablet](admin-acceptance/stage-1/owner-768.png) · [Owner phone](admin-acceptance/stage-1/owner-390.png) · [UK operations](admin-acceptance/stage-1/gb-operations-1440.png) · [UK packing queue](admin-acceptance/stage-1/gb-packing-queue-1440.png) · [Bangladesh finance](admin-acceptance/stage-1/bd-finance-390.png) · [Protected COD queue](admin-acceptance/stage-1/bd-cod-queue-390.png) · [Staff desktop](admin-acceptance/stage-1/staff-permissions-1440.png) · [Staff phone](admin-acceptance/stage-1/staff-permissions-390.png)

### Stage 1 workflow map

```mermaid
flowchart LR
  A[Market setup] --> B[Approved price and physical stock receipt]
  B --> C[Order and stock reservation]
  C --> D{Eligible for fulfilment?}
  D -->|Payment needs review| E[Finance verifies payment]
  E --> D
  D -->|Verified payment or eligible COD| F[Warehouse packing and dispatch]
  F --> G[Courier handover and tracking]
  G -->|COD settlement due| H[Finance reconciliation]
  G -->|Return received| I[Returns inspection]
  I -->|Refund review| J[Finance approval and settlement]
```

Stage 1 uses existing order events, stock movements and audit records as the evidence for workflow transitions. The next stages must address explicit packing-to-dispatch handoffs, partial shipment operations and any new action or audit fields through the relevant domain workspace. Live payment and settlement, approved Bangladesh prices, approved rates and courier arrangements, confirmed production warehouse addresses and policy approvals still require external decisions. [Screen hierarchy, capability flows and next steps](SHENERIO_ADMIN_SCREEN_REGISTRY.md#stage-1-navigation-and-staff-flows)

### Stage 1 verification

| Check | Result |
| --- | --- |
| Frontend and backend | TypeScript, production builds and ESLint passed. |
| Role and workspace browser checks | All eight role assignments were exercised. Owner dashboard and staff drawer checked at 1440px, 768px and 390px. Covered keyboard navigation into the UK packing queue, Bangladesh finance verification and filtered COD records, promotion draft navigation, staff discard and focus restoration, controlled listing and price changes, and session revocation. |
| Accessibility | Automated WCAG A/AA checks found no violations in the owner main view or mobile staff drawer. No document-width overflow or uncaught browser errors in the tested role views. |
| Staff API | Isolated invitations, MFA, recovery, access verification, market and action permissions, session revocation and audit records passed. |
| Market checkout and inventory API | UK and Bangladesh checkout, parallel stock reservations, duplicate receipts, COD reconciliation and discrepancy handling, payment holds, recorded delivery, return quarantine and refund controls passed. |
| Checkout and order browser regression | 17 checks passed across UK card sandbox, local COD, unavailable pricing, shipping, orders, payment settings and order details at the recorded widths. Automated accessibility reported no violations in those checked views. [Browser results](phase-3-checkout/browser-results.json) |
| Legacy concurrency script | The older global-stock fixture received HTTP 400 while adding an item to the bag. It seeds global product stock and does not receive matching local inventory. The market-aware concurrency case above passed against real local stock and order reservations. |

### Prior acceptance evidence

7 December 2026 · Local review and isolated MongoDB evidence

The existing Admin application now offers dedicated UK and Bangladesh workspaces for pricing, warehouse setup, couriers, recorded shipments, payment configuration, reconciliation and analytics. Orders open with the next action, customer tracking displays recorded events, and launch readiness requires an owner-confirmed warehouse. The [local review build](http://localhost:3084/#/admin) uses the isolated API and fixture accounts. Production launch remains blocked.

## Admin findings and changes

The baseline mixed warehouse, carrier and tax forms in Shipping, combined payment settings and reconciliation, and made market analytics difficult to find. Customer tracking displayed one status and could imply transit immediately after handover. There were also inconsistent first views for protected pages. The reorganised sidebar exposes related actions by role and market. Short workspace transitions respect reduced motion. Protected forms, settings and data panels share the same spacing, corners and typography. The original customer-facing design was retained around the new tracking disclosure.

The [screen registry](SHENERIO_ADMIN_SCREEN_REGISTRY.md) lists each view, including global and market-specific access, live dependencies, observed browser state, redesign scope and external blockers. [Desktop baseline](admin-acceptance/before/BD-dashboard.png) · [Desktop result](admin-acceptance/after/BD-dashboard.png) · [Phone warehouse form](admin-acceptance/responsive/BD-warehouse-form-390.png) · [Guest tracking](admin-acceptance/responsive/customer-order-tracking-390.png)

## Connected commerce flows

```mermaid
flowchart LR
  A[Approved catalogue and market price] --> B[Persistent bag]
  B --> C[Server quote and local delivery eligibility]
  C --> D[Order and batch reservation in one MongoDB transaction]
  D --> E[Payment verification or unpaid COD]
  E --> F[Picking and courier handover]
  F --> G[Recorded carrier updates and customer tracking]
  G --> H[Return request and warehouse inspection]
  H --> I[Refund approval and verified settlement]
  D --> J[Admin queues and reports]
  F --> K[Batch movements and order events]
  G --> J
  I --> J
```

| Boundary | Authoritative source and rules |
| --- | --- |
| Shop → bag → checkout | `products`, `market_products` and `carts`. The quote uses market currency, delivery selection and stock. Checkout persists the price snapshot, order reference and idempotency key. UK confirmed prices are £24.90 and £29.90. Bangladesh uses approved BDT values when configured. |
| Receiving → allocation → dispatch | `market_warehouses`, `market_stock_lots` and `inventory_events`. Planned stock remains separate. Verified, unexpired stock is used. Reservation changes available units, dispatch changes physical units, delivery changes neither. Before dispatch, approved cancellation releases reservations once. |
| Warehouse setup | Scoped `POST /admin/markets/:market/warehouses` persists structured address and location code, staff contacts and capabilities. Location code is unique within its market. Confirming an address requires the owner. A development warehouse can be used in isolated QA and is excluded from live readiness. There is no map dependency. |
| Carrier → tracking | The manual carrier update on an authorised order writes `order_events` and `audit_logs` in the same transaction as order state. A new handover is recorded as handed to courier. A later reported scan can move it into transit or another valid carrier status. Events record shipment identity, recording time, local time zone, actor, source, reference and evidence state. Location is optional and comes from the carrier report entered by staff. Customer views share a redacted timeline and link to the recorded HTTPS carrier page. |
| Hosted payments | The existing provider contract, signed event endpoint and refund receipt ledger preserve trusted state transitions. Pending eligible holds expire and release stock. A late verified capture is flagged for review. No real provider is configured. Success redirects do not confer a paid state. |
| Bangladesh COD | Delivery creates a reconciliation task. A settlement report is reviewed by authorised finance staff. Shortfalls or overpayments keep payment pending. Exact settlement was checked in isolation. Live COD, payout feeds and manual bank transfer reconciliation require approved arrangements. |
| Returns and refunds | Customer account and secure guest access create orders' return or cancellation requests. Staff review, authorise, record receipt and inspect. An active receiving warehouse is required for market-lot returns. Inspection or verified quarantine release controls stock. Authorisation, approval and verified settlement are separate. Refund settlement cannot restock units. |
| Operational messages | Existing outbox records `queued`, `sending`, provider acceptance, review or expiry. For enabled production events without a sender it records `awaiting_provider`. Acceptance by a mail server is not confirmed inbox delivery. Historical awaiting-provider jobs are held for review. |
| Reporting | `/admin/markets/:market/analytics` requires `finance.read` for that market. It uses 7, 30 or 90 local calendar days and the market currency. Gross sales are confirmed paid merchandise. Net sales subtract discounts and verified refunds. Shipping and tax are excluded. Outstanding COD counts open reconciliation across periods. Provider payout data is unavailable. |

The main order workflow is `pending → processing → dispatched → delivered`, with cancellation before dispatch where allowed. A dispatched order can have separately reported carrier exceptions. The current fulfilment model handles one shipment per order. The return case proceeds `requested → authorised → received → inspected → refund approved → verified settlement` when each step applies. Read the [previous operational audit and ownership guide](SHENERIO_COMMERCE_SYSTEM_AUDIT.md) for underlying collection mappings and handling steps.

## Database evidence

| Isolated change | Observed |
| --- | --- |
| Verified Bangladesh receipt and placement | 10 on hand and 0 reserved became 10 on hand and 1 reserved. The receipt replay changed nothing. |
| Courier handover and delivery | 9 on hand and 0 reserved afterward. The delivery event did not deduct a second unit. Handover-only search found the record, and the in-transit query found zero for that reference. |
| Tracking attempt | The stored `delivery_attempted` event had `Asia/Dhaka`, `recorded` evidence state and the supplied sorting-centre text. The guest saw that text and seven ordered events. The guest payload excluded the evidence reference and personal order data. |
| COD | The delivered order remained pending until reconciliation. Numerically short proof created a discrepancy. An exact isolated settlement of 249,500 minor units applied once. That amount is synthetic. |
| Return | Receipt put one unit in quarantine with zero verified units in the return lot. Inspection kept the unit in quarantine. Verified release returned the original batch to 10 on hand and 0 reserved. The completed case appeared in the completed filter. |
| Expired payment hold | 2 on hand and 2 reserved became 2 on hand and 0 reserved. A late signed payment was routed to review. |
| Signed partial refund replay | 12,500 minor units approved and 12,500 settled in the local provider contract test. Replay left the total unchanged. |
| Missing or failing sender | Approved event without a sender was `awaiting_provider`. A controlled sender exception was recorded as `needs_review` with one send attempt and no automatic resend or false delivery receipt. |
| Development warehouse | A structured record persisted in MongoDB, a duplicate internal location code returned 409, and the warehouse, stock, delivery and COD readiness checks stayed incomplete. |

MongoDB changes are additive. `market_warehouses` stores optional structured details and capabilities and has a partial unique index on `(marketCode, locationCode)`. `order_events` now has an order/time index and stores shipment metadata when available. `order_notification_jobs` can include `awaiting_provider`. Existing stock and order identifiers stay intact. Existing warehouse addresses remain saved and require owner confirmation before they qualify for live operations.

## Mandatory scenarios

The environment for mutation tests was the local replica set and the isolated NestJS APIs. Provider events ran against a separate local contract-test database. Source, role fixtures, exact requests and MongoDB assertions are in the [market integration test](../../backend/test/phase3-checkout.cjs), [staff permission suite](../../backend/test/phase2-security.cjs), [full browser capture](../../app/scripts/admin-acceptance-qa.mjs) and [checkout browser suite](../../app/scripts/backend-completion-browser-qa.mjs).

| # | Scenario | Observed result and disposition |
| --- | --- | --- |
| 1 | UK test card and customer history | Eligible order created with confirmed sandbox payment, reservation and account history. Passed in isolation. |
| 2 | Dispatch stock | Authorised carrier handover deducted the reserved batch quantity once. Passed. |
| 3 | Delivery stock | Verified delivery left stock unchanged after dispatch. Passed. |
| 4 | Cancel before dispatch | Batch reservations released once, including repeated cancellation. Passed. |
| 5 | Returns inspection and refund | Quarantine, verified batch release and separate settlement asserted. Passed in isolation. |
| 6 | Last stock unit | Two buyers raced. One order succeeded and one was rejected. Passed. |
| 7 | Failed or abandoned payments | Declines produced no order and expired holds released reservations. Late capture flagged. Passed in isolation. |
| 8 | Payment event order and replay | Existing signed contract cases covered duplicate and late events. Live processor-specific event ordering remains unverified. |
| 9 | Bangladesh COD delivery | Payment stayed pending after delivered. Passed in isolation. |
| 10 | COD reconciliation | Fresh finance access, reference uniqueness, discrepancy and exact reconciliation were tested. Live collection remains blocked. |
| 11 | UK staff → Bangladesh API | Scope denied. Passed. |
| 12 | Bangladesh staff → UK API | Scope and finance report denied. Passed. |
| 13 | Customer tracking | Guest browser and API showed recorded events. Passed. |
| 14 | Manual courier update | Attempt and delivery required recorded evidence. Audit and guest projections checked. Passed. |
| 15 | Unknown carrier location | Omitted location remained absent. No inferred transit or location. Passed. |
| 16 | Unconfigured gateway | Setup warning shown in Admin, checkout disabled and direct request refused in an isolated checkout-disabled profile. Passed. |
| 17 | Unknown warehouse address | Isolated development warehouse stayed ineligible for launch. Passed. |
| 18 | Missing BDT price | Quote and checkout UI blocked use of a missing local price. Passed. |
| 19 | Partial fulfilment and exceptions | Single-shipment carrier exceptions are supported. Multi-parcel and partial dispatch remain incomplete. A complete return-to-sender warehouse rehearsal is outstanding. |
| 20 | Repeat refund | Signed replay did not duplicate settlement. Passed in isolation. |
| 21 | Dashboard and analytics | Scoped values and sandbox revenue exclusion checked. Market-level reports display real status counts and honest zero sales. A complete merchant payout report requires a provider. |
| 22 | Staff role changes | Existing MFA, staff permission and revocation regression coverage. See the staff suite for verified operations. |
| 23 | Notification failure | A missing sender and a controlled delivery exception wrote distinct truthful queue states. The worker made one attempt and held ambiguous failure for review. Live sender and operator retry rehearsals remain outstanding. |
| 24 | Guest access and return | Cross-order private-code lookup failed. Correct guest retrieved its case and could submit a request. Passed. |
| 25 | Visual audit | 67 Admin desktop views and 18 tablet/mobile Admin views captured with zero route failures or viewport overflow. Six new tablet/mobile view checks included scoped Axe assertions. Customer tracking was a separate successful browser capture. |

Frontend TypeScript, lint, build and 39 content/validation tests passed. Backend build, lint, core regressions, OTP and recovery passed. Admin entry is approximately 133 kB minified, before transfer compression, with a separate approximately 408 kB global analytics chart chunk. The Vite build finished without the earlier Admin chunk-size warning.

## Readiness and acceptance decisions

- UK and Bangladesh each need current and confirmed physical stock, owner-confirmed dispatch and returns addresses, approved domestic services and rates, and reviewed policy, tax and duty treatment. Bangladesh pricing remains awaiting the client.
- Both markets need approved merchant arrangements, actual verified provider connectivity, settlement and refund rehearsals. UK bank transfer and Bangladesh COD still require cleared-funds or courier settlement evidence and written operational approval.
- Production order email and SMS require approved senders and a measured delivery rehearsal. The dedicated notifications view configures supported events, while an operator retry/review console remains outstanding.
- Multiple parcels, partial fulfilment, formal warehouse transfer between market batches, richer inspection details and return photo intake, market-linked support assignment and chat, read-only activity improvements and some full financial exports remain incomplete. Existing support, customer, marketing and editorial screens received shared styling and navigation rather than a complete screen-specific redesign.
- Approval for verified return terms, content and media, operational access, final acceptance testing, and owner sign-off remains pending. No production deployment, Git push, live charge or public checkout activation was performed.

## Files changed in this pass

- Admin views in `app/src/pages` · `Admin.tsx`, `AdminMarkets.tsx`, `AdminOrders.tsx`, `AdminReturns.tsx`, `AdminMarketDelivery.tsx`, `AdminMarketAnalytics.tsx`, `AdminSoftWorkspace.css`, `StaffPanel.tsx`.
- Customer tracking in `app/src/components` and `app/src/pages` · `OrderTrackingTimeline.tsx`, `OrderTrackingTimeline.css`, `Account.tsx`, `GuestOrder.tsx`.
- Backend under `backend/src/commerce` · `market.service.ts`, `market.controller.ts`, `order-management.service.ts`, `order-notifications.service.ts`, `checkout.controller.ts`, `returns.controller.ts`, `customer-order-timeline.ts`.
- Verification and handover · `backend/test/phase3-checkout.cjs`, `app/scripts/admin-acceptance-qa.mjs`, `app/scripts/backend-completion-browser-qa.mjs`, this report, the screen registry and the captures under `docs/implementation/admin-acceptance`.

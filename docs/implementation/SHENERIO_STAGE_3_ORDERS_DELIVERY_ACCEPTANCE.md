# SHENERIO Stage 3 acceptance

Stage 3 was implemented in the existing Admin Portal and verified through the Nest API, an isolated MongoDB replica set, and Chromium. The UK card and Bangladesh cash-on-delivery journeys used synthetic orders and courier records. [Local Admin](http://localhost:3084/#/admin)

## What changed

The Stage 2 acceptance report and the Admin usability audit identified two meaningful gaps. Picking existed, but confirming packing and handing a parcel to the courier shared the same operational action. The payment handoff led toward configuration instead of the order’s payment record. The existing marketplace checkout, stock ledger, order events, return inspection and guest access were retained.

- Country **Orders** now opens to five views: **New Orders**, **To Pack**, **Ready to Send**, **On the Way**, and **Problems**. The list has server-side order and tracking search, optional filters, and paging. It shows masked customer information and hides financial details from roles that lack finance access.
- The order drawer gives staff one main next action and sections for products, address, payment, picking, tracking, returns, and activity. The selected country follows links to stock batches, warehouse stock, delivery, returns, and payments. Finance and authorised customer-support actions retain identity verification.
- Inventory, order and operations staff can confirm the full picking list. Missing, damaged, short, partially packed or incorrect items and cancellation requests can be reported. The record stores the batch, quantity, responsible staff member and completion time. Incomplete allocations stay out of **Ready to Send**.
- **Track deliveries** separates the booking, pickup and handover steps. Staff enter a genuine reference after booking with the approved courier. Parcel dimensions, weight and a label reference are optional. A shipment can travel with a real booking reference while its tracking number is pending.
- Account history and secure guest lookup show recorded tracking events and their times, a service estimate when available, and an official tracking link when the selected courier has supplied a tracking number. Support and return requests remain available from the customer journey.

## Workflow and persistence

API paths in this table are relative to `/api/v1`. Country order paths use the prefix `/admin/markets/:market/orders/:id`.

| Staff or customer action | Actual API and service | Stored effect and next step |
| --- | --- | --- |
| Add to bag and review delivery | `POST /cart/items`, `POST /checkout/quote` via BagService and CheckoutPolicyService | The bag and quote leave stock unchanged. A country, supported delivery area, product price and warehouse must satisfy the whole order. |
| Place a test order | `POST /checkout` via CheckoutController and MarketService | The transaction creates one order and holds eligible warehouse batches. An order with confirmed test payment or eligible COD can go to packing. |
| Start packing, report a problem, or confirm quantities | `POST …/packing` via OrderManagementService | Writes packing state and audit events. Every allocation is checked against the original warehouse lot, quantity and expiry. Confirming packing leaves inventory and payment unchanged. |
| Save courier booking or mark waiting for pickup | `POST …/shipment` via OrderManagementService | Writes the parcel, service, booking and optional tracking and label references to the order. A failed booking can be reported and resolved. Neither booking nor pickup scheduling deducts stock. |
| Confirm actual handover | `PATCH …/orders/:id` via OrderManagementService and MarketService | A dispatch-authorised employee records courier evidence. The transaction consumes the hold, removes the physical units once, and writes shipment, stock and activity events. |
| Record courier progress or delivery | `PATCH …/orders/:id` via OrderManagementService | Saves the reported status and evidence internally. Failed or refused deliveries remain exceptions. Delivery does not deduct stock again or make cash-on-delivery orders paid. |
| Open payment record | `GET …/payment`, then `POST …/collection` for eligible isolated COD | Finance and the owner see the order’s own payment record after verification. The separate test collection action checks settlement evidence in the order currency. |
| Cancel or request a return | `PATCH …/orders/:id`, `POST …/returns`, or the signed-in or guest request API | Eligible cancellation releases the stock hold once. A parcel already sent follows the return workflow. Received items enter inspection before becoming sellable. |
| Open customer tracking | `GET /orders` or `POST /guest-orders/access` via CheckoutController and ReturnsController | Tracking projects customer-safe events from `order_events`. Internal actors, packing batches, booking evidence, provider references and shipment metadata are excluded from customer tracking. |

## Database and browser evidence

Quantities are **verified physical units / units held / units dispatched** for the test batch. The API suite observed these exact values.

| Check | United Kingdom | Bangladesh |
| --- | --- | --- |
| After checkout | **7 / 1 / 0** | **10 / 1 / 0**, payment pending |
| After confirming packing | **7 / 1 / 0** | **10 / 1 / 0**, payment pending |
| After courier handover | **6 / 0 / 1** | **9 / 0 / 1** |
| After delivery | **6 / 0 / 1** | **9 / 0 / 1**, payment still pending |

- Concurrent requests used the same checkout key and produced one UK order. Concurrent handovers created one stock movement. The last-unit regression with competing guest bags accepted one order and rejected the other. Cancelling an eligible unshipped order twice released its hold once.
- The UK tracking API returned **placed → test payment confirmed → preparing → packed → handed to courier → delivery failed → out for delivery → delivered**. The timestamp of every operational step matched the timestamp in MongoDB. The failed attempt appeared under **Problems** and did not set the order to delivered.
- The API verified that a packing exception blocks completion, an expired allocated batch cannot be packed, booking failure moves into **Problems**, and a parcel can be handed over with a genuine booking reference and no tracking number. A return remains separate from stock restoration.
- A second parcel recorded **Delivery refused → Returned to sender**. Its stock counts stayed at the post-handover values, and the guest opened a return request using the private access code. A packing session revoked after the employee started the order was rejected when it tried to confirm the batch.
- A separate carrier exception API check recorded **Lost → On the way → Damaged → Returned to sender** against an isolated dispatched fixture. Four shipment events were saved and zero additional inventory movements were recorded.
- The orders list returned **20, 20, and 11** records across three pages, with 51 unique results. Direct requests confirmed cross-country access is denied and inventory staff cannot book a courier. The browser role regression exercised all eight existing staff roles.
- A verified synthetic card failure left its units held until the payment hold expired. The expiry worker released those units on its first pass and made no second release. A late payment went to review.
- The browser drove both checkout journeys, packing, courier booking, handover, delivery, the protected payment record, signed-in order tracking and secure guest tracking. It checked layout at 1440, 768 and 390 pixels. The checkout regression also targets 1024 and 375 pixels.

The following times were read from MongoDB for the UK API test and matched against the customer projection. Times use Pakistan Standard Time on 10 December 2026.

| Customer event | Stored event | Time |
| --- | --- | --- |
| Order placed and test payment confirmed | Order creation and confirmed test payment | 22:53:17.391 |
| Preparing your order | `order_processing` | 22:53:17.561 |
| Packed | `order_packed` | 22:53:17.730 |
| Handed to courier | `order_dispatched` | 22:53:17.926 |
| Delivery failed | `delivery_failed` | 22:53:17.991 |
| Out for delivery | `delivery_out_for_delivery` | 22:53:18.062 |
| Delivered | `order_delivered` | 22:53:18.100 |

## Final verification

| Check | Result |
| --- | --- |
| TypeScript, frontend and backend production builds, frontend and backend ESLint | Passed. |
| UK and Bangladesh inventory, order and shipment API checks | Passed, including role revocation, a failed payment and stock-hold expiry, repeat checkout and handover, and refused and returned parcels. |
| Stage 1 and Stage 2 regressions | The eight-role browser suite, Stage 2 linked-record and stock suite, last-unit concurrency test and Stripe sandbox settings tests passed. |
| Browser checkout, staff workflow and customer tracking | Passed on the isolated application. No page overflow or uncaught runtime errors in the tested flows. Checkout and sampled Admin views returned zero violations in the automated axe checks from 375px to 1440px. |

During verification, an older browser selector matched both the filter label and the order-view navigation. The selector and the control’s accessible name were corrected. Running the stock and checkout scripts concurrently changed one snapshot between reads. Both passed when run in sequence. An added staff-revocation test hit the owner’s confirmation rate limit. It passed using a separate synthetic owner, with the application’s limit still in force. No remaining failed checks were observed in the completed runs.

## Screenshots from the running application

| Flow | Evidence |
| --- | --- |
| Orders before and after | [Before desktop](admin-acceptance/stage-3/orders-before-1440.png), [after desktop](admin-acceptance/stage-3/orders-after-1440.png), [after tablet](admin-acceptance/stage-3/orders-after-768.png), [before phone](admin-acceptance/stage-3/orders-before-390.png), [after phone](admin-acceptance/stage-3/orders-after-390.png) |
| UK staff | [Order details](admin-acceptance/stage-3/gb-details-1440.png), [picking and packing](admin-acceptance/stage-3/gb-packing-1440.png), [shipment booking](admin-acceptance/stage-3/gb-shipment-1440.png), [protected payment record](admin-acceptance/stage-3/uk-payment-record-1440.png) |
| Bangladesh staff | [Order details](admin-acceptance/stage-3/bd-details-390.png), [picking and packing](admin-acceptance/stage-3/bd-packing-390.png), [shipment booking](admin-acceptance/stage-3/bd-shipment-390.png) |
| Customers | [UK sandbox checkout](admin-acceptance/stage-3/gb-checkout-390.png), [Bangladesh sandbox COD](admin-acceptance/stage-3/bd-checkout-390.png), [signed-in tracking](admin-acceptance/stage-3/account-tracking-768.png), [guest tracking](admin-acceptance/stage-3/guest-tracking-390.png), [full UK tracking timeline](admin-acceptance/stage-3/uk-tracking-all-events-390.png) |

## Outstanding requirements

- Real courier services require approved companies, service areas, rates, estimates and domestic dispatch addresses. Manual booking records require real courier references. No external courier account or authenticated courier feed was used for this acceptance run. Provider tracking callbacks can be added when a courier is selected and supplies its authentication and shipment matching requirements.
- This stage sends complete orders in one parcel from the allocated warehouse using the delivery service agreed at checkout. Partial packing can be recorded as a problem. Split shipments, service changes that would reprice delivery, and automatic stock transfers are outside this release.
- Real UK card payments still require secure server configuration, the approved Stripe merchant account, a verified webhook, a real payment and refund rehearsal, and release approval. Bangladesh COD uses the isolated finance workflow. Production collection and verified settlement remain subject to approved merchant and courier arrangements.
- The wider legacy shared-stock fallback is outside this Stage 3 browser run. The modified daily workspace is the country order path. Delivery statuses for loss and damage are supported but this report does not count them as separately demonstrated browser journeys.

## Files changed in Stage 3

| Area | Files |
| --- | --- |
| Admin workspace | `app/src/pages/MarketOrderWorkspace.tsx`, `app/src/pages/MarketOrderWorkspace.css`, `app/src/pages/Admin.tsx`, `app/src/pages/AdminMarkets.tsx`, `app/src/pages/MarketRecords.tsx`, `app/src/pages/AdminMarketDelivery.tsx`, `app/src/lib/adminMarkets.ts`, `app/src/components/admin/CountryRecordDrawer.tsx` |
| Checkout, tracking and safe customer views | `app/src/pages/GuestOrder.tsx`, `app/src/components/OrderTrackingTimeline.tsx`, `backend/src/commerce/checkout.controller.ts`, `backend/src/commerce/checkout-policy.service.ts`, `backend/src/commerce/customer-order-timeline.ts`, `backend/src/commerce/returns.controller.ts` |
| Staff permissions, orders, stock and couriers | `backend/src/auth/market-permissions.ts`, `backend/src/commerce/market.controller.ts`, `backend/src/commerce/market.service.ts`, `backend/src/commerce/market-delivery.ts`, `backend/src/commerce/order-management.controller.ts`, `backend/src/commerce/order-management.service.ts` |
| Acceptance | `backend/test/phase3-checkout.cjs`, `app/scripts/stage3-orders-browser-qa.mjs`, `app/scripts/market-role-access-qa.mjs`, `app/scripts/phase3-checkout-browser-qa.mjs`, this report and the Stage 3 browser captures above |

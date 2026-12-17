# SHENERIO Stage 2 acceptance

Verified locally on 10 December 2026 using the real Nest API, Chromium and an isolated MongoDB replica set. All order, stock, staff and payment records used for these checks were synthetic. The development admin is available at [local Admin](http://localhost:3084/#/admin).

## Daily work

- Select **United Kingdom** or **Bangladesh**. The dashboard groups work under orders, payments, products and stock, deliveries, and customer requests. Reports and country settings have their own navigation.
- **Products** shows the listing, selling price and stock details. **Edit price** changes the selected country price and records the reason. Existing order totals retain their original price.
- **Inventory** shows verified quantities per warehouse, stock held for orders and items awaiting inspection. Open a product, choose **Receive stock**, enter the quantity, warehouse, condition, batch and expiry, and confirm the result. Batch, order, return and movement links carry the country and record context and respect staff permissions.
- **Warehouses → Add warehouse** starts with name, street address, town or city, and postcode. Contact details, dispatch settings and owner address approval sit under **More options**. The system assigns the warehouse code. A test warehouse cannot qualify for live dispatch.

## Inventory and fulfilment

UK and Bangladesh checkout use `market_stock_lots` by country, product, warehouse and batch. Checkout allocates unexpired verified units from one eligible domestic warehouse. The available count subtracts units held for orders. The warehouse must be active and enabled for dispatch, with an approved real address for production. The delivery service and active courier must cover the order’s address and dispatch from that warehouse. Available batches are picked in expiry order.

The earlier audit’s **145** represented stock across locations. **10** was the largest quantity available at any one eligible warehouse. Admin now labels these counts separately and shows the warehouse breakdown. In the Stage 2 fixture, two locations held 7 and 2 units. Admin displayed 9 across locations and the product API returned 7. A mixed bag still needs a single warehouse able to supply all items. Checkout prompts the customer to reduce quantities or order separately. A bag does not hold stock. Order placement holds stock atomically, dispatch removes it, cancellation releases it and returned items enter inspection.

The shared product editor holds product information and photos. The legacy shared inventory remains visible to the owner under **More options → Older stock records** for reference. Its quantities cannot contribute to managed checkout. The API test gave a legacy product 999 shared units and confirmed UK availability was zero until verified warehouse stock was received.

## Acceptance checks

| Check | Starting state and action | Expected and observed result |
| --- | --- | --- |
| A · Product edit | Product manager edited a local draft in the browser through `PATCH …/products/:id/listing`. | Pass. The draft saved and the staff account could not publish it. |
| B · Price | Authorised staff set an isolated UK price to £11.25 through `PATCH …/products/:id/price`. A separate API scenario placed a UK order at £54.80, then changed the underlying price. | Pass. MongoDB saved 1125 minor units, and the original order stayed at £54.80. Stock-only staff received HTTP 403 when attempting a price change. |
| C · Receipt | Received two inspected units through `POST …/receipts` in the browser. The API suite also submitted an expired batch and a duplicate receipt. | Pass. The new lot held 2 received, 2 verified and 0 held units. The expired submission was rejected and the duplicate did not add units. |
| D · Availability | Posted verified quantities of 7 and 2 to different warehouses. Read the country inventory and product API. | Pass. Physical 9, ready across locations 9, maximum from one warehouse 7. |
| E · Mixed bag | Added products with otherwise sufficient stock in different warehouses and requested `POST /checkout/quote`. | Pass. HTTP 400 and a clear single-warehouse message. No reservation or order was created. |
| F · Hold | Started with 7 verified and 0 held in the dispatch batch. Added two units to a bag, read the quote, and placed a sandbox order. | Pass. The bag and quote left the batch at 7/0. Order placement changed it to 7 verified and 2 held. |
| G · Dispatch | Started the Bangladesh fixture with 10 verified and 1 held. Attempted dispatch from a UK warehouse, then used the assigned Bangladesh warehouse through `PATCH …/orders/:id`. | Pass. Cross-country dispatch was rejected. Correct dispatch recorded a movement of −1 physical and −1 held. |
| H · Delivery | A dispatched order had 9 verified and 0 held. Recorded delivery with carrier evidence. | Pass. Tracking reflected delivery and the batch remained at 9/0. Isolated COD stayed unpaid until finance confirmed collection. |
| I · Cancellation | UK dispatch batch at 7 verified and 2 held. Submitted the same cancellation twice. | Pass. Batch returned to 7 verified and 0 held. The second request did not increase stock. |
| J · Return | Received one returned unit against the Bangladesh test order through `POST …/returns/:id/action`. Verified it against the original batch through `POST …/lots/:id/adjust`. | Pass. Inspection lot initially held 0 verified and 1 awaiting inspection. The authorised release returned the original batch from 9 to 10 verified. Duplicate and cross-country release attempts were rejected. |
| K · Concurrency | Two sandbox checkouts attempted the last verified UK unit using the updated `test/concurrency.cjs`. | Pass. One request returned HTTP 201, the other HTTP 400. Stock changed from 1 verified and 0 held to 1/1, then to 1/0 after repeat cancellation with one release movement. |
| L · Permissions | Tested eight staff roles, both country boundaries, owner-only changes, and a revoked session. | Pass. Each role’s visible navigation and API rights matched its permitted scope. Cross-country stock history and batch requests returned HTTP 403. |
| M · Record links | Opened the product, related order, picking allocation, stock batch, warehouse and history in Chromium. Opened a Bangladesh return from the stock history and followed its link back to the movements. | Pass. The selected product, order and warehouse followed the record links. The return opened behind identity verification and linked back to its own movements. |
| N · Responsive admin | Used Chromium at 1440, 768, 390 and 375px and checked the stock drawer with axe. | Pass. No document overflow or uncaught page errors on the tested flow. The stock drawer returned no violations in the scanned WCAG rules. |
| O · Paging | Inserted 61 uniquely numbered movements for one batch and queried `GET …/inventory-history`. | Pass. Pages contained 25, 25 and 11 unique results. Search found the specific older entry. |

The updated concurrency test exercised the managed UK flow. The older shared-stock fallback was outside this run. Refund, delayed payment after hold expiry, signed provider event replay and failed notification cases were also checked in the isolated API suite. The checkout browser regression covered UK sandbox card, unpriced Bangladesh checkout, Bangladesh sandbox COD, and order and shipping views. Its scanned elements had no axe violations at the tested widths from 375px to 1440px. Automated accessibility checks do not cover all assistive technology behaviour.

## Browser evidence

- Inventory [before](admin-acceptance/before/GB-inventory.png), [desktop](admin-acceptance/stage-2/inventory-1440.png), [tablet](admin-acceptance/stage-2/inventory-768.png), [390px](admin-acceptance/stage-2/inventory-390.png), [375px](admin-acceptance/stage-2/inventory-375.png).
- [Product finder](admin-acceptance/stage-2/products-1440.png), [product stock details](admin-acceptance/stage-2/product-stock-details-1440.png), [price edit](admin-acceptance/stage-2/price-edit-1440.png), [receipt confirmation](admin-acceptance/stage-2/receipt-confirmation-1440.png).
- [Order picking](admin-acceptance/stage-2/related-order-1440.png), [stock batch](admin-acceptance/stage-2/stock-batch-1440.png), [warehouse details](admin-acceptance/stage-2/warehouse-details-1440.png), [warehouse form](admin-acceptance/stage-2/warehouse-form-390.png), [stock history](admin-acceptance/stage-2/stock-history-1440.png), [linked return](admin-acceptance/stage-2/linked-return-390.png), [return stock history](admin-acceptance/stage-2/return-history-390.png).
- [Owner dashboard desktop](admin-acceptance/stage-2/permissions/owner-1440.png), [owner dashboard mobile](admin-acceptance/stage-2/permissions/owner-390.png), [staff permissions mobile](admin-acceptance/stage-2/permissions/staff-permissions-390.png), [Stripe setup mobile](admin-acceptance/stage-2/stripe-settings-390.png).

## Stripe and launch requirements

Open **Admin → United Kingdom → More options → Payment setup**. The owner can save separate Test and Live credentials. Each requires the Stripe secret API key, the signing secret from the Stripe endpoint shown in Admin, and the owner password. Set `STRIPE_SETTINGS_ENCRYPTION_KEY` once in the server’s secret store and retain it across deployments. Set `API_PUBLIC_URL` to the public HTTPS API origin so Admin shows the correct endpoint. The admin never displays saved secrets. Stripe’s account and webhook checks report independently. [Stripe API keys](https://docs.stripe.com/keys) · [Webhook signatures](https://docs.stripe.com/webhooks/signature)

Real UK payments require an approved Stripe UK account, verified signed live events, UK dispatch and delivery configuration, approved tax-inclusive pricing, published policies, business contact information, an HTTPS storefront and explicit production launch approval. Checkout redirects to the Stripe-hosted page and records payment only after a verified event matches the order. Stripe credentials and any customer card data belong in their respective secure interfaces. [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create) · [Stripe fulfilment](https://docs.stripe.com/checkout/fulfillment)

Automated tests cover owner-only access, Test/Live mode validation, encrypted storage, signed event handling, wrong-total rejection, matching an order, clearing the unchanged bag on confirmation and replay protection. This environment used locally signed synthetic payloads. A real Stripe account check, hosted payment, refund and live launch still require approved merchant credentials and rehearsal. Bangladesh card payment and production COD continue to depend on approved provider and courier arrangements and commercial terms.

## API and files

API routes use `/api/v1`. Under `/admin/markets/:market`, read the base route, `/products/:id/summary`, `/stock-batches`, `/inventory-history`, `/orders`, `/orders/:id`, `/orders/:id/picking`, `/returns` and `/launch-readiness`. Updates use `PATCH /products/:id/price`, `/products/:id/listing` and `/orders/:id`. Create records using `POST /warehouses`, `/receipts`, `/lots/:id/adjust` and `/returns/:id/action`. The storefront uses `GET /products/:id`, `POST /carts`, `POST /cart/items`, `GET /checkout/options`, `POST /checkout/quote` and `POST /checkout`. Stripe uses `GET` and `POST /admin/stripe/:mode`, `POST /admin/stripe/:mode/check`, and `POST /payment-events/GB/stripe` or `/payment-events/GB/stripe/test`.

| Area | Files |
| --- | --- |
| Admin navigation and product records | `app/src/pages/Admin.tsx`, `app/src/components/admin/OperationalWorkspace.tsx`, `app/src/components/admin/AdminProductCatalog.tsx`, `app/src/pages/AdminProductEditor.tsx` |
| Warehouse, inventory and related records | `app/src/pages/AdminMarkets.tsx`, `app/src/pages/AdminMarkets.css`, `app/src/pages/AdminStockRecords.tsx`, `app/src/components/admin/CountryRecordDrawer.tsx`, `app/src/pages/AdminOrders.tsx`, `app/src/pages/AdminReturns.tsx`, `app/src/lib/adminMarkets.ts` |
| Payment and readiness UI | `app/src/pages/AdminStripeSettings.tsx`, `app/src/pages/AdminLaunchReadiness.tsx`, `app/src/pages/Checkout.tsx`, `app/src/lib/checkout.ts` |
| Commerce API | `backend/src/commerce/market.service.ts`, `backend/src/commerce/market.controller.ts`, `backend/src/commerce/order-management.service.ts`, `backend/src/commerce/returns.controller.ts`, `backend/src/commerce/checkout-policy.service.ts`, `backend/src/commerce/checkout.controller.ts`, `backend/src/commerce/commerce.controller.ts` |
| Payment API and server configuration | `backend/src/commerce/stripe-settings.service.ts`, `backend/src/commerce/stripe-settings.controller.ts`, `backend/src/commerce/payment-events.controller.ts`, `backend/src/commerce/payments.service.ts`, `backend/src/commerce/commerce.module.ts`, `backend/.env.example`, `backend/package.json`, `backend/package-lock.json` |
| Tests | `app/scripts/stage2-stock-browser-qa.mjs`, `app/scripts/market-role-access-qa.mjs`, `app/scripts/phase3-checkout-browser-qa.mjs`, `backend/test/phase3-checkout.cjs`, `backend/test/concurrency.cjs`, `backend/test/stripe-settings.cjs` |

The picking record carries the batch, warehouse and order references needed for the next orders and delivery work. Multi-warehouse splitting and automatic stock transfers remain out of the current checkout flow. Supporting those would require explicit transfer or shipment records, delivery calculation per shipment, and atomic reservation and cancellation across locations.

# SHENERIO London · Phase 3

## Delivery and payment status

| Feature | Status | Behaviour |
| --- | --- | --- |
| UK pricing and checkout | Implemented and tested | LUMICLEAR Target Serum £24.90 and Radiance Cream £29.90. Guests and account holders use GBP, postcode-aware delivery and verified domestic stock. |
| Bangladesh checkout and pricing | Implemented and tested | BDT prices require a separate approved entry for each product. LUMICLEAR checkout is blocked while those prices are missing. The BDT journey was tested with a synthetic SKU in the isolated database. |
| Shipping management | Sandbox only | The owner can configure market couriers, postal coverage, estimates, charges, active services, dispatch locations and HTTPS tracking templates. Settings changes require confirmation and write an audit entry. Existing orders retain their chosen service and courier after edits. |
| Free UK delivery | Awaiting client configuration | The draft threshold is £50. The rule applies strictly above the saved threshold. The owner can choose the merchandise subtotal before or after discounts and select eligible services. The draft applies only when deliberately saved. |
| COD checkout and reconciliation | Sandbox only | Checks the market, courier, postal area and merchandise limits. Adds the configured fee to the server total. Test orders start unpaid. Marking delivery opens reconciliation. Finance must verify access and record the collection reference separately. Sandbox collections are excluded from revenue. |
| Inventory and order fulfilment | Implemented and tested | Orders reserve verified, unexpired lots from one domestic warehouse. Dispatch consumes that reservation. Cancellation releases it once. Returned items are inspected before any resale. Admin Orders exposes fulfilment, case status, tracking and notification history. |
| Hosted card and local online payments | Awaiting merchant integration | The provider contract supports GBP and BDT, hosted-session creation and provider-authenticated events. The event handler matches the order, currency, amount and provider reference and records each event once. Card entry and live checkout are disabled. |
| Bank transfer and live COD settlement | Awaiting merchant integration | No bank details, payment instructions or live collection controls are available. Cleared-funds verification, provider onboarding and reconciliation evidence remain dependencies. |
| Courier booking | Awaiting client configuration | Staff book with the chosen courier and enter its tracking number manually. Courier API booking and tracking verification are not implemented. |
| Notifications | Sandbox only | Order, payment, dispatch, tracking update, delivery, cancellation and refund notifications use the existing queue. An isolated mail transport captures test messages for synthetic recipients. SMTP acceptance is distinct from delivery. SMS is unavailable. |
| Live tax, duties and returns policy | Awaiting client configuration | Tax settings stay in draft and are excluded from sandbox totals. Production refund settlement is not implemented. |

## Browser captures

Screenshots are from the running application with synthetic test addresses, stock and orders. The Bangladesh COD example uses a synthetic product, price, courier and delivery charge.

| Screen | Desktop | Phone |
| --- | --- | --- |
| UK checkout and card sandbox | [1440px](phase-3-checkout/uk-card-sandbox-1440.png) | [390px](phase-3-checkout/uk-card-sandbox-390.png) |
| Bangladesh checkout before approved pricing | — | [390px](phase-3-checkout/bangladesh-unpriced-390.png) |
| Bangladesh COD checkout | [1440px](phase-3-checkout/bangladesh-cod-1440.png) | [390px](phase-3-checkout/bangladesh-cod-390.png) |
| UK Orders | [1440px](phase-3-checkout/uk-orders-1440.png) | — |
| Bangladesh Orders | [1440px](phase-3-checkout/bangladesh-orders-1440.png) | [390px](phase-3-checkout/bangladesh-orders-390.png) |
| UK Shipping | [1440px](phase-3-checkout/uk-shipping-1440.png) | [390px](phase-3-checkout/uk-shipping-390.png) |
| Bangladesh Payment Methods | [1440px](phase-3-checkout/bangladesh-payments-1440.png) | [390px](phase-3-checkout/bangladesh-payments-390.png) |
| Bangladesh order and fulfilment | [1440px](phase-3-checkout/bangladesh-fulfilment-1440.png) | [390px](phase-3-checkout/bangladesh-fulfilment-390.png) |

## Validation

- Frontend and backend builds, TypeScript and ESLint passed. Vite still reports the admin bundle above its default size-warning threshold.
- All 39 frontend content tests passed. The backend core suite, OTP and password recovery tests passed. The earlier Phase 2 staff security regression also passed against its isolated service.
- [Phase 3 API test](../../backend/test/phase3-checkout.cjs) exercises GBP and BDT quotes, approved-price blocking, local stock, concurrent checkout, guest and account orders, idempotency, settings revisions, access checks, COD reconciliation, dispatch and cancellation, returns and refund filters, test emails and provider event deduplication.
- [Browser results](phase-3-checkout/browser-results.json) record checkout at 1440, 1024, 768, 390 and 375px and the admin screens at 1440 and 390px. The checks covered market switching, UK sandbox card checkout, Bangladesh sandbox COD checkout, mobile navigation, keyboard dismissal and return of focus, overflow and axe. The results apply to Chromium and the recorded screens.

## Private review and activation

The isolated preview runs at [checkout](http://localhost:3084/#/checkout) and [admin](http://localhost:3084/#/admin). Its [API health endpoint](http://localhost:4084/api/v1/health) reports an isolated MongoDB connection. The real Atlas configuration and business data were excluded from Phase 3 testing. No push or deployment was made.

Before launch, confirm Bangladesh prices, verified stock receipts and dispatch addresses, delivery coverage and approved rates, couriers and estimates, the UK free-delivery calculation, Bangladesh COD collection partner and settlement rules, merchant accounts, tax and duty treatment, terms and returns, and verified email and SMS senders. Payment providers will need their own verified adapter, hosted session flow and settlement testing.

## Source files changed in Phase 3

- Frontend checkout and tests · `app/src/lib/checkout.ts`, `app/src/pages/Checkout.tsx`, `app/scripts/checkout-validation.test.mjs`, `app/scripts/phase1-market-browser-qa.mjs`, `app/scripts/phase3-checkout-browser-qa.mjs`
- Admin · `app/src/pages/AdminMarketDelivery.tsx`, `app/src/pages/AdminMarkets.tsx`, `app/src/pages/AdminMarkets.css`, `app/src/pages/AdminOrders.tsx`, `app/src/pages/AdminStoreOperations.tsx`, `app/src/pages/MarketRecords.tsx`
- Commerce · `backend/src/commerce/bag.service.ts`, `checkout-policy.service.ts`, `checkout.controller.ts`, `commerce.module.ts`, `market-delivery.ts`, `market.controller.ts`, `market.service.ts`, `order-management.service.ts`, `order-notifications.service.ts`, `payment-events.controller.ts`, `payments.service.ts`, `returns.controller.ts`, `store-settings.ts`. Files without a repeated path are in `backend/src/commerce/`.
- Infrastructure and verification · `backend/.env.example`, `backend/src/auth/auth.module.ts`, `backend/src/main.ts`, `backend/test/phase3-checkout.cjs`

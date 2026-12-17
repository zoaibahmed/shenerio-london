# SHENERIO London payment and order tracking acceptance

## Test connection repair

The saved Test secret and publishable key both decrypted successfully. Each contained two identical copies in one field. Stripe’s account endpoint returned HTTP 401 (`StripeAuthenticationError`) for the stored secret. The previous check converted that response to HTTP 502. Neither the decrypted values nor Stripe’s raw error text were recorded during diagnosis.

The Admin form and API now reject concatenated credentials. The saved duplicate is reported as `STRIPE_KEY_DUPLICATE` with HTTP 422 before any Stripe request. A fresh provider authentication failure returns 422, missing provider permissions return 403, rate limiting returns 429, connection failures return 503, provider failures return 502, and unexpected application errors return 500. Temporary failures preserve the last verified account. The audit records a safe error category and a Stripe request reference when available. [Stripe error handling](https://docs.stripe.com/error-handling?lang=node)

The repair was checked against the actual saved record, with a real Stripe rejection of a disposable key, and with signed webhook and checkout regressions in an isolated database. Merchant account verification, CLI forwarding and hosted Stripe Test payment are separate checks that still need freshly rotated Test credentials entered in Admin. Use the signing secret issued for the intended listener and paste it once. No Live settings or records were changed. [Stripe local webhook forwarding](https://docs.stripe.com/cli/listen)

## Stripe key-entry retest

The drawer previously opened on Live. In development the server returns `allowed: false` for Live, and `<fieldset disabled>` disables its controls. The local backend also lacked `STRIPE_SETTINGS_ENCRYPTION_KEY`, which separately blocked Test saves. Owner authentication was enforced by the existing API guard. Password verification runs at save time.

Local Payment Setup now opens in Test. The Live view explains the restriction and links directly back to Test. On the authorised production site, use the owner’s Admin session over HTTPS and enter Live credentials in the drawer after the server encryption master key is provisioned. Setting up keys does not enable live checkout. [Stripe API key modes](https://docs.stripe.com/keys)

The local master key was provisioned without displaying it and the backend restarted. A read-only check on the normal local database confirmed Test entry and encrypted storage are ready, with no merchant credentials saved and Live checkout disabled. That database is not the isolated store required for test orders.

Chromium verified editable Test inputs, the visibility controls, clear errors for an incorrect key mode and owner password, encrypted persistence after a valid save with disposable values, and blank replacement fields after reload. The real Stripe API rejected a disposable invalid key during **Check Connection**. The app kept the connection unverified and displayed the authentication error. Merchant connection and actual Stripe-hosted charges remain pending until the owner enters their Test credentials. [Editable desktop form](admin-acceptance/payment-tracking/after-key-entry.png) · [Editable mobile form](admin-acceptance/payment-tracking/mobile-key-entry.png)

## Review captures

These are Chromium captures of the running application. Checkout and tracking screenshots use isolated synthetic orders and stock. The signed Stripe fixtures use a local signing secret and no merchant account.

| Screen | Evidence |
| --- | --- |
| Payment Setup | [Previous screen](admin-acceptance/basic-admin/after-stripe-setup-blocker.png) · [Revised screen](admin-acceptance/payment-tracking/after-payment-setup.png) |
| Key entry and notification status | [Desktop form](admin-acceptance/payment-tracking/after-key-entry.png) · [Mobile form](admin-acceptance/payment-tracking/mobile-key-entry.png) · [Keys saved and local notification verified](admin-acceptance/payment-tracking/test-keys-saved-and-signed-fixture.png) |
| Checkout and payment | [Storefront with the card provider unavailable](admin-acceptance/payment-tracking/storefront-payment-handoff.png) · [Internal sandbox decline](admin-acceptance/payment-tracking/isolated-decline.png) · [Internal sandbox confirmation](admin-acceptance/payment-tracking/isolated-order-confirmation.png) · [Return after locally signed payment confirmation](admin-acceptance/payment-tracking/signed-fixture-payment-return.png) |
| Transactions and order details | [Order with transaction link](admin-acceptance/payment-tracking/order-and-related-transaction.png) · [Related transaction](admin-acceptance/payment-tracking/payment-transaction.png) |
| Tracking | [Manual update in Admin](admin-acceptance/payment-tracking/manual-tracking.png) · [My Orders and tracking timeline](admin-acceptance/payment-tracking/customer-my-orders-and-timeline.png) · [Private guest lookup](admin-acceptance/payment-tracking/secure-guest-tracking.png) |

## What was connected

- **Payment Setup.** The owner can open the key drawer directly, choose Test or Live, and save or replace credentials following recent identity verification. The API encrypts the keys server-side and returns status. Connection testing queries Stripe for merchant account details and capabilities. Notification verification requires a correctly signed event for that mode. Live activation and disabling are separate from saving credentials.
- **Checkout.** The existing storefront now uses one hosted Checkout path for UK card payments. SHENERIO validates the market, address, products, delivery and server-calculated GBP total. It creates a persistent reference and reserves stock before asking Stripe for a Checkout Session. Stripe collects card and billing details and handles authentication. The return screen reports the status of the signed-in customer’s order or the privately verified guest order. The signed Stripe update can confirm the order even after the browser has closed. [Stripe Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create) · [Stripe fulfilment guidance](https://docs.stripe.com/checkout/fulfillment?ui=full-page)
- **Transactions and returns.** The transaction detail links to its order and any associated refund record. Staff see the provider, order reference, amount, currency, payment state and a sanitised failure reason where recorded. An approved Stripe refund uses the original payment and remaining refundable amount. It stays awaiting settlement until verified by Stripe. Test refunds stay out of live totals. A refund does not restock a physical parcel. [Stripe webhook guidance](https://docs.stripe.com/webhooks)
- **Tracking.** Warehouse and order staff can record a courier booking, tracking number, official link, handover and subsequent delivery evidence from Order Details where permitted. Order and audit records include the actor, source and timestamps. Account and guest views display actual customer-visible milestones, with incomplete steps left undated. Customer support and eligible returns are available from the order. Carrier updates in this build are manual.

## Test results

| Test | Observed result |
| --- | --- |
| Builds and static checks | Frontend `npm run build` ran TypeScript and Vite. Backend `npm run build` ran TypeScript. Both projects passed `npm run lint`. |
| Frontend regression tests | All 39 existing tests passed. |
| Owner access and credential storage | Signed-in owner used Test key entry and reloaded the page. Saved credential values were absent from plaintext in MongoDB and the API response. Replacement fields were blank. Live entry was disabled locally. UK and Bangladesh order staff received HTTP 403 for Stripe administration. |
| Stripe contract | Actual Stripe SDK signature checking and isolated MongoDB passed with outbound Stripe calls stubbed. Covered invalid signatures, incorrect environment, declined attempts, wrong amount and currency, duplicate payment delivery, delayed events, late capture review and a partial refund with duplicate settlement events. |
| Browser checkout and return | Internal sandbox decline created no order and held no stock. A successful sandbox order was linked from Orders to Payment Transactions and back. Separately, a locally signed Stripe completion updated an isolated card order while Chromium was closed. A return URL alone left the order pending. The confirmed return showed the persisted reference. |
| Tracking and permissions | Chromium recorded packing, booking, handover, in transit, out for delivery and delivered. Delivery was present in the audit and customer timeline. The guest flow rejected an incorrect code and showed the assigned order with the correct private code. A Bangladesh order manager was denied access to the UK order. |
| Concurrency and cancellation | Two checkouts competed for one UK unit and only one succeeded. Pre-dispatch sandbox cancellation released stock once. Duplicate handover left physical stock unchanged. |
| Browser accessibility | Tested the key drawer and order details in Chromium at 1440px and 390px with reduced motion. Scoped axe checks found no WCAG A/AA violations in the tested regions. The mobile drawer opened and closed by keyboard and restored focus to its action. No uncaught page errors were captured in the tested flows. |

### Observed stock in MongoDB

One isolated UK warehouse batch began with five verified units. One item was ordered and delivered.

| Recorded step | Physical stock | Held for orders | Cumulative units handed over |
| --- | ---: | ---: | ---: |
| Before checkout | 5 | 0 | 0 |
| Order accepted | 5 | 1 | 0 |
| Packing confirmed | 5 | 1 | 0 |
| Courier booking saved | 5 | 1 | 0 |
| Handover confirmed | 4 | 0 | 1 |
| After duplicate handover and delivery | 4 | 0 | 1 |

## Merchant verification still required

**Actual Stripe connection is unverified.** The owner’s merchant Test keys were not supplied for this run. There is no genuine Stripe card-entry screenshot, provider-side authorisation, or Stripe test refund result yet. Samples used for technical verification stayed in isolated loopback MongoDB. No live payment or refund was attempted. No push or deployment was made.

For the merchant rehearsal, use the isolated local checkout environment with `ENABLE_SANDBOX_CHECKOUT` and `STRIPE_TEST_CHECKOUT_ENABLED` explicitly enabled, with `FRONTEND_ORIGIN` set to its loopback storefront origin. The server requires a persistent 32-byte `STRIPE_SETTINGS_ENCRYPTION_KEY`, encoded as 64 hexadecimal characters in the server secret store. Enter the merchant Test keys in **Payment Setup → Configure Stripe → Test**. Run **Check Connection**, forward Stripe Test events to `/api/v1/payment-events/GB/stripe/test` using the Stripe CLI, save the matching signing secret and check notifications. Rehearse a hosted test payment, decline, authentication where applicable and a partial refund. [Stripe testing](https://docs.stripe.com/testing) · [Stripe local webhook forwarding](https://docs.stripe.com/webhooks)

Live UK checkout remains gated by secure production hosting and a reachable HTTPS endpoint, verified UK merchant capabilities and signed live notifications, the completed rehearsal, approved prices and sellable stock, eligible delivery, contact and policy settings, tax, verified notifications and explicit owner authorisation. Live refunds have a separate approval gate. Bangladesh online payments need their own approved provider. Verified courier API updates require an approved provider integration.

## Files changed in this pass

- Admin · `app/src/pages/AdminStripeSettings.tsx`, `app/src/pages/AdminStripeSettings.css`, `app/src/components/admin/CountryRecordDrawer.tsx`, `app/src/pages/AdminTransactions.tsx`, `app/src/pages/AdminReturns.tsx`, `app/src/pages/MarketFinanceWorkspace.tsx`, `app/src/pages/MarketOrderWorkspace.tsx`
- Storefront · `app/src/pages/Checkout.tsx`, `app/src/pages/Checkout.css`, `app/src/pages/Account.tsx`, `app/src/pages/GuestOrder.tsx`, `app/src/lib/checkout.ts`, `app/src/components/StripeCheckoutReturn.tsx`, `app/src/components/CustomerOrderDetails.tsx`, `app/src/components/OrderTrackingTimeline.tsx`, `app/src/components/OrderTrackingTimeline.css`
- API and configuration · `backend/src/commerce/stripe-settings.service.ts`, `backend/src/commerce/stripe-settings.controller.ts`, `backend/src/commerce/payment-events.controller.ts`, `backend/src/commerce/payments.service.ts`, `backend/src/commerce/checkout-policy.service.ts`, `backend/src/commerce/checkout.controller.ts`, `backend/src/commerce/commerce.service.ts`, `backend/src/commerce/commerce.module.ts`, `backend/src/commerce/finance.service.ts`, `backend/src/commerce/transaction-filters.ts`, `backend/src/commerce/customer-order-timeline.ts`, `backend/src/commerce/returns.controller.ts`, `backend/src/commerce/order-management.service.ts`, `backend/src/commerce/market.controller.ts`, `backend/src/main.ts`, `backend/.env.example`
- Verification · `app/scripts/payment-tracking-qa.mjs`, `backend/test/stripe-tracking-contract.cjs`, this report and the linked captures in `docs/implementation/admin-acceptance/payment-tracking/`

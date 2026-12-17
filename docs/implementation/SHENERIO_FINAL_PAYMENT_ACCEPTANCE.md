# SHENERIO London · Simplified Admin and payment acceptance

**Review date** 14 December 2026  
**Scope** The existing Admin Portal, its payment and return workflows, and verified refund summaries in customer order history.  
**Client review** [Local client-review Admin](http://localhost:3095/#/admin). Authenticated client review requires the owner’s confirmed account and approved sign-in email delivery.  
**Live payments** Blocked. No SHENERIO Stripe merchant account has been verified from this environment. No real money moved.

## Admin workspace

The normal owner sidebar contains Dashboard, Products, Orders, Payment Transactions, Returns & Refunds, Payment Setup and Team & Access. Payment Setup opens the protected **Advanced store settings** workspace. Courier, warehouse, stock, delivery, diagnostics and policy tools retain their existing backend connections. [Settings acceptance and browser evidence](SHENERIO_SETTINGS_ACCEPTANCE.md)

| Screen | Browser evidence |
| --- | --- |
| Simplified sidebar | [Desktop](admin-acceptance/payments-final/sidebar-1440.png) · [Phone](admin-acceptance/payments-final/sidebar-390.png) |
| Payment Transactions | [Desktop](admin-acceptance/payments-final/transactions-1440.png) · [Phone](admin-acceptance/payments-final/transactions-390.png) |
| Transaction details | [Desktop](admin-acceptance/payments-final/transaction-details-1440.png) · [Phone](admin-acceptance/payments-final/transaction-details-390.png) |
| Stripe | [Payment Setup](admin-acceptance/payments-final/stripe-setup-1440.png) · [Test connection status](admin-acceptance/payments-final/stripe-test-1440.png) · [Empty test credential form](admin-acceptance/payments-final/stripe-test-key-form-1440.png) · [Live readiness](admin-acceptance/payments-final/stripe-live-1440.png) |
| Connected records | [Order details with payment action](admin-acceptance/payments-final/order-payment-link-1440.png) · [Related return and refund](admin-acceptance/payments-final/refund-link-1440.png) |

Screenshots containing test orders were captured against the isolated MongoDB QA environment. The business-record view excludes sandbox orders.

## Data and permissions

- **Payments** use the existing order payment, provider event and return records. The transaction query scopes by market, currency and dataset, then applies reference or customer search, payment status, date and server pagination. The drawer shows the persisted order and payment references, applicable refund history, event dates, and safe payment-failure information.
- **Owner** reviews protected transaction detail and authorised customer emails, configures Stripe, and controls approval and provider submission. **Product Manager** handles product, local price and stock operations. **Order Manager** sees payments linked to assigned-market orders. **Returns & Refunds Manager** sees payments connected to assigned-market return cases and can prepare the return for review. Approving money movement remains separately restricted.
- **Orders** show item quantities and supported price lines. Address, customer contact and notes require the existing protected order access. The payment action leads to the related transaction. The transaction links back to its order and to return cases when the user has access.
- **Refunds** retain the paid-amount, cumulative refund, inspection and authorisation checks. An approved amount and a confirmed settlement are separate stages. Customer tracking shows a refund amount only after verified settlement is recorded, or after an authorised settlement in the isolated test environment.
- **Stripe** has separate test and live credentials, secure write-only storage, a real account check, signed payment updates, launch requirements and sanitised connection activity. Selecting Verify Webhook checks the server’s recorded signed-event evidence. [Stripe keys](https://docs.stripe.com/keys) · [Stripe event verification](https://docs.stripe.com/webhooks)

## Validation results

- Production builds and ESLint passed for the frontend and backend. The frontend content suite passed 39 tests. Backend regressions passed authentication, stock, customer support, returns-related order handling, media protection and concurrent checkout. One order won the last UK item. A repeated cancellation released the stock hold once.
- Browser payments and order/refund links passed at 1440, 1280, 1024, 768, 390 and 375 pixels. The transaction workspace passed the checked Axe WCAG A/AA scope and the six connected journeys reported zero page runtime errors.
- Sandbox checkout wrote one UK GBP transaction and one Bangladesh BDT transaction through the real checkout API. The UK test card appeared as Successful and Bangladesh COD appeared as Pending. Each checkout left two physical units with one held and none dispatched. Replaying the same checkout request created no extra order.
- API checks verified that a UK Order Manager could open the payment linked to a UK order without access to the transaction directory or customer email. The product role could access neither the transaction nor unrelated financial data. The returns role could open a payment only after a related return existed and could neither approve the refund nor submit it to a provider. A Bangladesh role could not retrieve the UK record.
- Isolated provider runs verified amount and currency mismatches, invalid signatures, processing, paid and failed states, rollback, repeated events, full and partial refunds, duplicate refund submission, expired holds, and late payment review. Refund confirmation left physical and reserved stock intact. Stripe configuration checks covered missing encryption, rejected credentials, encryption, signed test updates, rotation and disconnection. No genuine merchant account passed verification.

## Files in the payment and simplified navigation pass

- Admin and storefront `app/src/pages/Admin.tsx`, `app/src/pages/AdminTransactions.tsx`, `app/src/pages/AdminTransactions.css`, `app/src/pages/AdminStripeSettings.tsx`, `app/src/pages/AdminMarkets.tsx`, `app/src/pages/AdminReturns.tsx`, `app/src/pages/MarketOrderWorkspace.tsx`, `app/src/pages/StaffPanel.tsx`, `app/src/lib/adminMarkets.ts`, `app/src/pages/Account.tsx`, `app/src/pages/GuestOrder.tsx` and `app/src/components/OrderTrackingTimeline.tsx`.
- Backend `backend/src/auth/market-permissions.ts`, `backend/src/commerce/markets.ts`, `backend/src/commerce/market.controller.ts`, `backend/src/commerce/finance.controller.ts`, `backend/src/commerce/finance.service.ts`, `backend/src/commerce/payments.service.ts`, `backend/src/commerce/stripe-settings.controller.ts`, `backend/src/commerce/stripe-settings.service.ts`, `backend/src/commerce/checkout.controller.ts`, `backend/src/commerce/returns.controller.ts` and `backend/src/commerce/customer-order-timeline.ts`.
- Tests `app/scripts/payment-transactions-qa.mjs`, `app/scripts/settings-acceptance-qa.mjs`, `app/scripts/final-admin-browser-qa.mjs`, `backend/test/phase3-checkout.cjs`, `backend/test/stage4-payments.cjs` and `backend/test/settings-stripe-connection.cjs`.

## Before live activation

UK card payments require the approved Stripe merchant account, a public storefront and HTTPS notification endpoint, deployment-side key encryption, a genuine signed payment update, provider payment and refund rehearsal, UK operational readiness and owner approval. Bank transfer needs approved customer instructions and a verified funds process. Bangladesh requires an approved collection partner for live COD and a separately approved online provider. No code has been pushed or deployed.

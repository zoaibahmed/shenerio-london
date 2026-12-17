# SHENERIO London · Stage 4 Payments and Finance

Stage 4 adds a country-specific **Payments** workspace and consolidates merchant settings under **Payment setup** in the existing Admin. The storefront changes are confined to payment information in checkout, account orders and secure guest order access. All transaction rehearsals used a loopback MongoDB replica set and the isolated API on port 4084. The provider probes used separate databases on that replica set. No funds moved.

## Routes and daily work

| Task | Admin or storefront action | Service and durable record |
|---|---|---|
| View payments | Choose a market and open **Payments**. Verify identity. Choose Money Received, Waiting for Payment, Cash to Confirm, Refund Requests, Payouts to Bank or Payment Problems. | `GET /api/v1/admin/markets/:market/finance` queries orders and return cases with market, currency and environment filters. The list searches references and paginates 20 rows. Date filters use London or Dhaka boundaries. The KPIs cover the selected market and environment across all dates. |
| Open linked records | **Open in Payments** from an order, **View Order** from a payment, or **View refund** from a return. | Payment detail uses the order ID. Refund detail uses the return case ID and links to the source order. The API checks market permissions and recent identity verification independently of navigation. |
| Report courier cash | Open a delivered Bangladesh COD order in **Cash to Confirm**, then **Record courier cash report**. | `POST /admin/markets/BD/finance/:id/courier-report` records the amount, report date, reference and actor. It leaves the order unpaid and preserves physical stock. A short or excess amount appears in Payment Problems. |
| Confirm settlement | Check the business settlement receipt, then **Confirm Money Received**. | `POST /admin/markets/BD/finance/:id/cash-receipt` requires recent finance verification and a courier report. It stores a separate settlement record and audit entry. Shortfalls and overpayments stay unpaid. Receipt references are unique per market. |
| Report bank transfer | In the eligible UK test checkout, place a bank-transfer order and enter a test reference. The same report is available from account orders or secure guest lookup. | `POST /orders/bank-transfer/report` and `POST /guest-orders/bank-transfer/report` enforce account or guest ownership. A report records the customer's reference and leaves the payment pending. |
| Check bank receipt | Open the UK payment and select **Check bank receipt**. | `POST /admin/markets/GB/finance/:id/bank-receipt` verifies the reference, date, amount, order state and stock hold. An exact receipt records one test confirmation. An underpayment or a receipt after cancellation remains a finance review item. |
| Approve and confirm refund | Open **Refund Requests** and review the original payment and return case. | Approval reserves the eligible amount. A test reimbursement requires a separate receipt. A production Stripe request uses a stable case-specific idempotency key and requires signed confirmation before settlement. Neither action restores warehouse stock. |
| Review payouts | Open **Payouts to Bank**. | `GET /admin/markets/:market/finance/payouts` and its detail endpoint use authorised Stripe GBP payout data when available. Included transactions are read for reconciled automatic payouts. The provider portal is the fallback. |

Money Received is the sum of recorded customer payments before refunds and fees. Confirmed refunds come from verified refund amounts stored on those orders. Cash to Confirm counts delivered COD orders still unpaid. A Stripe charge, a provider payout and a bank receipt are distinct records. GBP and BDT totals are never added together.

## Stripe and merchant controls

- Stripe Checkout hosts card entry. The order stays pending until a signed update matches the provider session, order reference, currency and amount. The checkout return screen indicates that verification is still in progress. [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment)
- The API key and signing secret have separate AES-256-GCM envelopes with random nonces and mode-specific authenticated context. The encryption key is supplied by the server environment. A missing or invalid key blocks credential storage. Finance responses and owner status responses omit credentials. Save, replace, pause and disconnect require the owner’s current password.
- Credential rotation permits the previous signing secret for ten minutes. An event signed with that secret cannot verify the replacement. Disconnect removes the API key and retains verification of existing signed payment updates. Production credential entry and signed live updates are unavailable in local development. [Stripe API keys](https://docs.stripe.com/keys) · [Webhook signatures](https://docs.stripe.com/webhooks/signature)
- Production checkout additionally requires a verified UK Stripe account, verified signed payment updates, valid HTTPS storefront origin, approved UK launch settings and explicit owner enablement. Live refunds have a separate server approval flag. The Bangladesh provider adapter contract is market-scoped and validates expected amounts and currency. A Bangladesh merchant integration is awaiting provider selection.
- Payout lists show Stripe’s amount, status and expected arrival when available. Included balance transactions show source references, amounts, fees and net values. Stripe’s payout status does not certify receipt on a SHENERIO bank statement. [Stripe payout fields](https://docs.stripe.com/api/payouts/object) · [Stripe balance transactions](https://docs.stripe.com/api/balance_transactions/list)

## Isolated database evidence

| Rehearsal | Result |
|---|---|
| UK card through local provider adapter | The simulated hosted session was linked to a pending £33.40 order. An injected database failure rolled back the payment event and kept the bag. Replaying the signed callback saved one paid event, cleared the matching bag and left stock at two on hand and one held. |
| Pending, rejected and delayed events | The processing event kept the order unpaid. Wrong signature, market, currency and amount were rejected. A second paid callback applied no state change. A late payment moved to review. A failed/expired hold released two units without changing the two physical units recorded. |
| UK bank transfer | The £33.40 test order held one unit. The customer report and a short receipt left payment pending. An exact receipt recorded one confirmation even when resubmitted. On hand, held and dispatched were **10 / 1 / 0** both before and after receipt. Cancellation released the hold to **10 / 0 / 0**. A later receipt on a cancelled order stayed in review. |
| Bangladesh COD | The BDT 2,495.00 order stayed pending after delivery and after the courier report. A short report and short settlement could not confirm payment. The correct settlement reference confirmed the test payment once. Stock held one of ten units at checkout. Handover changed it to **9 on hand / 0 held / 1 dispatched**. Delivery and finance confirmation did not deduct stock again. |
| Refunds | Local signed provider events recorded a pending partial refund before BDT 125.00 was confirmed. Replays did not reapply it. A following declined refund stayed failed and left the confirmed total at BDT 125.00. A separate full £33.40 refund settled once and left inventory unchanged. The Bangladesh manual reimbursement recorded BDT 10.00 against the existing return case. Provider refund processing and stock inspection are independent. |
| Dispute | A signed simulated dispute linked to the matching transaction and opened a review item without changing the paid amount. |
| Permissions and reporting | Direct requests denied a wrong-market finance user and a UK order-only role. Recent verification was required for protected finance detail. GBP and BDT queue counts and totals were compared with stored records. Test and live lists stayed separate. |

## Browser evidence

All captures show the running local application. Order references are synthetic. Guest access codes and password fields are masked.

- [Payments before](admin-acceptance/stage-4/payments-before.png) · [Payments after at 1440px](admin-acceptance/stage-4/payments-after-1440.png) · [768px](admin-acceptance/stage-4/payments-after-768.png) · [390px](admin-acceptance/stage-4/payments-after-390.png)
- [Payment setup before](admin-acceptance/stage-4/setup-before.png) · [Country selection](admin-acceptance/stage-4/setup-country-selection.png) · [UK setup after](admin-acceptance/stage-4/setup-uk-1440.png) · [UK setup on mobile](admin-acceptance/stage-4/setup-uk-390.png) · [Bangladesh setup on mobile](admin-acceptance/stage-4/setup-bangladesh-390.png)
- [Owner credential drawer](admin-acceptance/stage-4/stripe-credential-drawer.png) · [UK bank receipt](admin-acceptance/stage-4/bank-transfer-record.png) · [Bangladesh COD receipt](admin-acceptance/stage-4/bangladesh-cash-record.png) · [Payout fallback](admin-acceptance/stage-4/payouts-fallback.png)
- [Refund record](admin-acceptance/stage-4/refund-record.png) · [Bank-transfer checkout](admin-acceptance/stage-4/checkout-bank.png) · [Customer transfer report](admin-acceptance/stage-4/checkout-bank-reported.png) · [Finance verification form](admin-acceptance/stage-4/bank-verification-form.png)

## Checks executed

| Check | Result |
|---|---|
| API startup and database health | Passed. `GET /api/v1/health` returned `database: connected` and `isolatedTest: true`. |
| TypeScript, ESLint and production builds | Passed in frontend and backend. |
| Frontend content and checkout tests | 39 passed. |
| Backend package regression suite | Passed pricing, authentication, products, support, warehouse concurrency and approved-media access. The last-unit test allocated one order and rejected the second. |
| Market checkout, stock, COD, bank, refund and permission regressions | Passed against the isolated replica set. |
| Stripe credentials and signing tests | Passed owner protection, invalid/missing encryption handling, encrypted storage, signature and mode validation, test/live isolation, key rotation, revocation and local live-checkout refusal. A built-assets scan found no key-shaped credential strings. |
| Chromium at 1440px, 768px and 390px | Passed payment setup, record navigation in both directions, COD and refund detail, mobile guest bank checkout, customer reporting and finance receipt entry. Tested panels had no page overflow, runtime errors or scoped axe violations. The Stripe return and cancellation views displayed pending or closed status without confirming an order. |
| Live merchant activity | Awaiting credentials and approval. Provider account verification, external webhook delivery, real card capture, refunds and payouts have no real-provider acceptance result. |

## External configuration and evidence still required

| Item | Current status |
|---|---|
| Active UK Stripe merchant and real test mode | Local signing, encrypted storage and the adapter were rehearsed. A merchant must supply authorised Stripe test access and verify a real hosted checkout, payment notification, refund and payout. Live merchant verification and owner activation are outstanding. |
| Bangladesh online payments | Provider contract and BDT validation are in place. Merchant selection, credentials and a verified callback/refund rehearsal are outstanding. |
| Bangladesh COD | Collection and settlement are working in the isolated store. Production requires approved BDT product prices, delivery areas and rates, a dispatch warehouse, an approved cash collection partner and a signed settlement procedure. |
| UK bank transfer | Owner-approved test instructions and finance confirmation are available in the isolated store. Verified business account instructions, an approved stock-hold policy and a production reconciliation rehearsal are outstanding. |
| Refunds and reporting | Provider failure and pending events were exercised locally. Actual merchant refund execution, payout failures, payout-to-bank reconciliation and live webhook delivery remain unverified. Failed provider refunds need Finance review before any replacement request. Production manual reimbursement for bank transfers and COD awaits an approved settlement process. |
| Store launch | Confirm market tax treatment, policies, delivery terms, authorised warehouse and courier configuration before enabling payments. Configure server-side encryption and secrets securely with the owner. No API credentials are needed in source control or chat. |

## Stage 4 source changes

| Area | Files |
|---|---|
| Finance workspace | `app/src/pages/MarketFinanceWorkspace.tsx`, `app/src/pages/MarketFinanceWorkspace.css`, `app/src/pages/Admin.tsx`, `app/src/pages/AdminMarkets.tsx`, `app/src/pages/AdminStoreOperations.tsx`, `app/src/pages/MarketRecords.tsx` |
| Setup and linked records | `app/src/pages/AdminStripeSettings.tsx`, `app/src/pages/AdminBankTransfer.tsx`, `app/src/pages/AdminReturns.tsx`, `app/src/pages/MarketOrderWorkspace.tsx` |
| Customer payment states | `app/src/components/BankTransferReport.tsx`, `app/src/lib/checkout.ts`, `app/src/pages/Checkout.tsx`, `app/src/pages/Account.tsx`, `app/src/pages/GuestOrder.tsx` |
| Finance and payments API | `backend/src/commerce/finance.controller.ts`, `backend/src/commerce/finance.service.ts`, `backend/src/commerce/commerce.module.ts`, `backend/src/commerce/payments.service.ts`, `backend/src/commerce/stripe-settings.controller.ts`, `backend/src/commerce/stripe-settings.service.ts`, `backend/.env.example` |
| Order and refund integration | `backend/src/commerce/checkout.controller.ts`, `backend/src/commerce/checkout-policy.service.ts`, `backend/src/commerce/order-management.service.ts`, `backend/src/commerce/returns.controller.ts`, `backend/src/commerce/customer-order-timeline.ts` |
| Tests | `backend/test/phase3-checkout.cjs`, `backend/test/stage4-payments.cjs`, `backend/test/stripe-settings.cjs`, `app/scripts/stage4-finance-browser-qa.mjs`, `app/scripts/market-role-access-qa.mjs` |

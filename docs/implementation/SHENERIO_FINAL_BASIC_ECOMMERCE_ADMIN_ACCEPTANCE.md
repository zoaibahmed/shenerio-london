# SHENERIO London Admin acceptance

14 December 2026 · Local acceptance against an isolated MongoDB replica

The Admin menu has nine main destinations. The dashboard, orders, catalogue, payments, returns, content and settings use the same ivory, blush and plum visual system. The storefront keeps its approved layouts and images by default. Published content changes only the existing campaign, banner, footer links and policy surfaces where the owner has authorised them.

## Browser evidence

- Dashboard before [desktop](admin-acceptance/basic-admin/before-dashboard-1440.png) · [mobile](admin-acceptance/basic-admin/before-dashboard-390.png)
- Dashboard after [desktop](admin-acceptance/basic-admin/after-dashboard-1440.png) · [mobile](admin-acceptance/basic-admin/after-dashboard-390.png) · [zero confirmed sales](admin-acceptance/basic-admin/after-dashboard-empty-desktop.png)
- Real dashboard navigation and motion [screen recording](admin-acceptance/basic-admin/dashboard-motion.mp4)
- Orders [before](admin-acceptance/basic-admin/before-orders.png) · [desktop](admin-acceptance/basic-admin/after-orders-1440.png) · [mobile](admin-acceptance/basic-admin/after-orders-390.png) · [order details](admin-acceptance/basic-admin/after-order-details.png)
- Returns [prior eight-view layout](admin-acceptance/final-review/GB-returns.png) · [before, protected entry](admin-acceptance/basic-admin/before-returns-refunds.png) · [desktop](admin-acceptance/basic-admin/after-returns-refunds-1440.png) · [mobile](admin-acceptance/basic-admin/after-returns-refunds-390.png) · [mobile case details](admin-acceptance/basic-admin/after-return-details-390.png)
- Payment Setup [before](admin-acceptance/basic-admin/before-payment-setup.png) · [UK desktop](admin-acceptance/basic-admin/after-payment-setup-1440.png) · [UK mobile](admin-acceptance/basic-admin/after-payment-setup-390.png) · [Stripe secure storage blocker](admin-acceptance/basic-admin/after-stripe-setup-blocker.png) · [Bangladesh desktop](admin-acceptance/basic-admin/after-bangladesh-payment-setup-1440.png) · [Bangladesh mobile](admin-acceptance/basic-admin/after-bangladesh-payment-setup-390.png)
- Products [desktop](admin-acceptance/basic-admin/after-products-1440.png) · [mobile](admin-acceptance/basic-admin/after-products-390.png) · [stock intake](admin-acceptance/basic-admin/after-add-stock.png)
- Payment Transactions [desktop](admin-acceptance/basic-admin/after-payment-transactions-1440.png) · [mobile](admin-acceptance/basic-admin/after-payment-transactions-390.png)
- Website Content [desktop](admin-acceptance/basic-admin/after-website-content-1440.png) · [mobile](admin-acceptance/basic-admin/after-website-content-390.png)
- Store Settings [desktop](admin-acceptance/basic-admin/after-store-settings-1440.png) · [mobile](admin-acceptance/basic-admin/after-store-settings-390.png)
- Team & Access [desktop](admin-acceptance/basic-admin/after-team-access-1440.png) · [mobile](admin-acceptance/basic-admin/after-team-access-390.png)
- Role-specific dashboards [UK Product Manager](admin-acceptance/basic-admin/after-role-products.png) · [UK Order Manager](admin-acceptance/basic-admin/after-role-orders.png) · [Bangladesh Returns Manager](admin-acceptance/basic-admin/after-role-returns.png)

The reference recording used a compact KPI row, a large primary chart and an adjacent activity panel. SHENERIO follows that hierarchy with its existing identity, a short action queue and truthful empty charts. The retailer’s own records will replace the isolated examples shown in the acceptance captures.

## Dashboard data and destinations

The dashboard reads authenticated MongoDB aggregates from `GET /api/v1/admin/markets/:market/dashboard?days=30`. The owner can review both markets individually. Dashboard selections use London and Dhaka calendar dates, with 7, 30 and 90 day periods inclusive of today. GBP and BDT figures remain in their original currencies. No conversion or combined currency total is computed.

| Figure | Definition | Destination |
|---|---|---|
| Confirmed net sales | Recorded card, cash or bank receipts with a confirmation date, less verified refunds. The amount includes original delivery and taxes. Refunds adjust the original receipts. | Confirmed transactions for the selected market and dates |
| Payments received | One confirmed receipt per order, including a fully refunded receipt in the count. | Same confirmed transaction list |
| Orders placed | Orders created in the period, including unpaid and later-cancelled orders. | All orders for the selected market and dates |
| New orders | Orders created in the period that remain in the New Orders queue. | Filtered New Orders queue |
| Products | Current catalogue records, including drafts. | Products for the selected market |
| Low or out of stock | Sellable listings with zero eligible units, or with checked and unheld units at or below the saved stock threshold. | Filtered Products view |
| Payment problems | Failed payments and recorded issues such as collections, transfer or provider review. | Filtered Payment Transactions |
| Pending returns | Open return requests, receipts, inspections and refunds awaiting confirmation. | Open Returns queue |

The trend date represents either placement or recorded confirmation. The status chart uses current states for orders placed in the period. Product rankings use units on confirmed, non-cancelled orders, excluding fully refunded transactions and subtracting product quantities on confirmed settled returns. Transaction amounts represent order receipts and refunds. Payouts remain a separate finance record. Pending COD, sandbox activity and unverified refunds do not contribute to net sales. Older records without a payment confirmation date are omitted from the financial series.

Each KPI updates from the latest backend response. The browser refreshes on dashboard entry, focus, manual request and a one-minute timer while visible. The chart loads only when there is data to plot. A keyboard-accessible table provides the same daily values. Page, card, drawer and value transitions use opacity, short movement and reduced-motion support.

## Daily workflows

| Page | Implemented behaviour |
|---|---|
| Products | Catalogue editing remains available to the owner. Country Products shows price, availability and listing state. Add Stock reuses the existing receipt transaction. An intake saved before warehouse assignment changes no stock balance. |
| Orders | Country-scoped queue and existing server-backed filters. Authorised staff can see customer names, protected contact details, delivery and saved billing addresses. New orders snapshot SKU and image. Historical lines display the information saved when they were placed. |
| Payment Transactions | Confirmed and problem filters match the dashboard aggregates. Order and refund links open the related records. Provider failure details can only be shown when the provider supplied a usable record. |
| Returns & Refunds | Three queues, compact empty messages, customer names and reasons where recorded, and a focused case drawer. Existing approval, inspection and genuine settlement rules remain in force. |
| Payment Setup | Owner-only test and live Stripe setup retains encrypted secrets, verified connection and webhook status. Bangladesh shows the actual missing online provider and links to Cash on Delivery setup. |
| Website Content | Private drafts, previews, revision history and approval-based publication. The owner can manage three campaign texts, two campaign photographs, managed announcements and scheduling, existing editorial and newsletter modules, customer-care footer links, social links and policy drafts. The third campaign keeps its existing animated background. |
| Store Settings and Team & Access | Existing owner-only business, delivery, email, checkout, policy and team controls are accessible from the main menu. The Shipping Policy has draft, review, publication and history. |

## Checks

- TypeScript and production builds for frontend and backend, plus both ESLint commands.
- The 39 existing frontend tests and backend pricing, authentication, product, support, media, cancellation and last-unit checkout regressions.
- Provider-contract tests verified expiry, duplicate payment handling, verified refunds, stock preservation and order matching using isolated fixtures.
- Dashboard verification matched GBP and BDT record totals across periods, excluded a sandbox payment and unpaid COD, accounted for partial and full refunds, and blocked cross-market access.
- A pending intake stayed unavailable until warehouse assignment. Repeating its confirmation added five sellable units once.
- Chromium covered 54 page and width combinations at 1440, 1280, 1024, 768, 390 and 375 px. The dashboard tests exercised chart selection, market switching, filtered navigation, keyboard dismissal and reduced motion. Chromium reported zero console errors or page exceptions and 18 axe scans returned zero violations. The observed initial dashboard layout shift was 0.0011. [QA script](../../app/scripts/premium-admin-qa.mjs).
- The separate Settings regression passed 46 route and viewport checks at 1440 and 390 px, including MongoDB persistence and owner permissions. [Settings captures](admin-acceptance/settings).
- The dashboard chart module and its library built as a lazy chunk of 108.60 kB gzipped. The production build emitted no bundle-size warning.

## Launch dependencies

UK live card payments await deployment-level encryption provisioning, a verified Stripe merchant and live keys, a public HTTPS webhook with signed confirmation and owner approval. Bangladesh online payments await a selected and approved provider. Live cash collection, delivery arrangements, local commercial terms, approved policy wording and production mail remain dependent on the owner’s confirmed configuration. No merchant credentials or live checkout were exercised for this acceptance. Physical-device and non-Chromium checks remain outside this capture.

The desktop process policy blocked starting an additional private-review frontend process. All captures and verification in this report came from the existing running local QA application.

## Files changed

**Admin and QA**  
`app/scripts/payment-transactions-qa.mjs`, `app/scripts/premium-admin-qa.mjs`, `app/scripts/settings-acceptance-qa.mjs`, `app/src/components/admin/admin-format.ts`, `app/src/lib/adminMarkets.ts`, `app/src/lib/adminRecords.ts`, `app/src/lib/settingsNavigation.ts`, `app/src/pages/Admin.tsx`, `AdminCommerceDashboard.tsx`, `AdminMarkets.tsx`, `AdminPremium.css`, `AdminReturns.tsx`, `AdminSettings.tsx`, `AdminTransactions.tsx`, `DashboardTrend.tsx`, `EditorialAdmin.tsx`, `MarketOrderWorkspace.tsx`.

**Storefront content**  
`app/src/components/AnnouncementBar.tsx`, `app/src/components/Footer.tsx`, `app/src/data/editable-storefront.ts`, `app/src/data/editorialDefaults.ts`, `app/src/pages/CustomerInformation.tsx`, `app/src/pages/Home.tsx`.

**Backend under `backend/src/commerce`**  
`checkout.controller.ts`, `commerce-dashboard.ts`, `editorial.controller.ts`, `finance.service.ts`, `management.controller.ts`, `market.controller.ts`, `market.service.ts`, `returns.controller.ts`, `store-policy.controller.ts`, `store-settings.controller.ts`, `store-settings.ts`, `transaction-filters.ts`.

**Acceptance evidence**  
This report and the captures under `docs/implementation/admin-acceptance/basic-admin`. For Stripe setup prerequisites and earlier settings verification, see the [payment acceptance](SHENERIO_FINAL_PAYMENT_ACCEPTANCE.md) and [settings acceptance](SHENERIO_SETTINGS_ACCEPTANCE.md) reports.

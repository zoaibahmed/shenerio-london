# SHENERIO London · Final client review acceptance

| Decision | Status |
|---|---|
| Local client-review environment | Prepared on the existing storefront and Admin with a dedicated database. [Review storefront](http://localhost:3085/) · [Approved catalogue in Chromium](admin-acceptance/final-review/client-review-catalogue.png) |
| Client sign-in | Pending provision of the actual owner account and approval of the review email sender. |
| Live selling | Disabled. Merchant, delivery, stock, tax and policy launch requirements still apply. |
| Source handover | Local changes and browser evidence. The QA service and review service use separate databases. |

[Owner guide](SHENERIO_FINAL_CLIENT_OWNER_GUIDE.md) · [Browser evidence](admin-acceptance/final-review/) · [Order and warehouse evidence](SHENERIO_STAGE_3_ORDERS_DELIVERY_ACCEPTANCE.md) · [Payments and finance evidence](SHENERIO_STAGE_4_PAYMENTS_FINANCE_ACCEPTANCE.md)

The later Settings and simplified Admin passes have current browser evidence, integration findings and launch requirements. The screen inventory below records the earlier review. [Settings acceptance](SHENERIO_SETTINGS_ACCEPTANCE.md) · [Simplified Admin and payment acceptance](SHENERIO_FINAL_PAYMENT_ACCEPTANCE.md)

## What changed

- **Owner Home** brings both countries together with separate GBP and BDT totals. The switcher has All Markets, United Kingdom and Bangladesh. Store-wide settings open from Settings. Country-specific work opened from All Markets asks the user to choose a country. Scoped staff see only their assigned countries and permitted actions.
- **Daily work** is organised around orders, payments, stock, deliveries and customer requests. Payment tasks open the finance queue. Orders, payments, refunds and returns link to the underlying record in the same country.
- **Product and stock** separate the shared catalogue from the local selling price, website listing and warehouse stock. The country product record has focused views for the overview, price, stock, listing and history according to its permissions.
- **Courier, warehouse and tax editing** open in focused drawers. Warehouse details show separately whether an address is approved and whether the site has stock. Courier details show related services and the actual manual tracking method. Tax Setup shows the saved draft, adviser approval and effective checkout status separately.
- **Team & Permissions** has search, account state filters, pagination and a staff record with profile, country roles, security and activity. The access preview uses capability data from the backend. A recorded last sign-in comes from a successful session. Older accounts may show that no sign-in timestamp is recorded yet.
- **Returns, enquiries and discounts** open records or edit forms in drawers. Finance owns the step from refund approval to provider or test settlement.
- **Payment Setup** shows the actual connection state first. The technical settings are available to the owner through Set Up Card Payments. Test controls are confined to the isolated QA workspace.

## Security findings and controls

The inspected tax and courier forms had no application default for the owner password or account email. Their old adjacent free-text and `current-password` inputs were consistent with browser credential autofill. The original browser profile and its credential store were unavailable, so the source of the recording’s filled values could not be reproduced directly. The new forms render fresh credential fields with autocomplete disabled, use a separate textarea for the reason, and keep the password out of drafts. The API rejects the signed-in owner’s email as the change reason and still verifies the current password. Staff MFA and short-lived access verification remain in force.

The review server accepts only a dedicated loopback database and refuses startup with test-login, test-payment or live-payment flags. Operational test data stays in another database. The review catalogue was seeded from the existing confirmed source and contains the two approved products. MongoDB verified **zero users, orders, returns, warehouses, stock lots and merchant records**, £24.90 for the Target Serum, £29.90 for the Radiance Cream, and pending Bangladesh prices. The planned first allocation is 4,000 units per market across both products. Sellable stock is zero.

Stripe receives hosted events at a public HTTPS endpoint. The local setup describes CLI forwarding for test-mode events. The platform retains signed event verification and encrypted, write-only merchant credentials. UK activation additionally requires explicit server authorisation, confirmed provider rehearsal, owner enablement and approved store requirements. [Stripe webhook setup](https://docs.stripe.com/webhooks) · [Stripe CLI](https://docs.stripe.com/cli)

## Admin inventory from the running navigation

The entries below are visible to the owner in the reviewed build. The underlying permissions filter staff access. For a country-scoped page, All Markets opens a country chooser. Staff-only management commands and related product, shipment, payment and return records open from their parent pages.

| Area | Page | Evidence |
|---|---|---|
| Home | Dashboard | [Owner Home](admin-acceptance/final-review/all-dashboard.png) · [UK](admin-acceptance/final-review/GB-dashboard.png) · [Bangladesh](admin-acceptance/final-review/BD-dashboard.png) |
| Home | Reports | [UK reports](admin-acceptance/final-review/GB-reports.png) · [Bangladesh reports](admin-acceptance/final-review/BD-reports.png) |
| Home | Store Readiness | [UK](admin-acceptance/final-review/GB-store-readiness.png) · [Bangladesh](admin-acceptance/final-review/BD-store-readiness.png) |
| Orders & Delivery | Orders | [Orders](admin-acceptance/final-review/GB-orders.png) · [Order detail](admin-acceptance/final-review/workflows/gb-details-1440.png) · [Packing](admin-acceptance/final-review/workflows/gb-packing-1440.png) |
| Orders & Delivery | Deliveries | [Delivery queue](admin-acceptance/final-review/GB-deliveries.png) · [Shipment](admin-acceptance/final-review/workflows/gb-shipment-1440.png) |
| Orders & Delivery | Returns | [Return requests](admin-acceptance/final-review/GB-returns.png) |
| Orders & Delivery | Payments | [UK](admin-acceptance/final-review/GB-payments.png) · [Bangladesh](admin-acceptance/final-review/BD-payments.png) · [Cash receipt](admin-acceptance/final-review/workflows/bangladesh-cash-record.png) · [Refund](admin-acceptance/final-review/workflows/refund-record.png) |
| Products & Stock | Products | [Shared catalogue](admin-acceptance/final-review/shared-products.png) · [UK products](admin-acceptance/final-review/GB-products.png) · [Product record](admin-acceptance/final-review/product-drawer-1440.png) · [Add product](admin-acceptance/final-review/add-product-1440.png) · [Edit product](admin-acceptance/final-review/edit-product-1440.png) |
| Products & Stock | Inventory | [UK](admin-acceptance/final-review/GB-inventory.png) · [Bangladesh](admin-acceptance/final-review/BD-inventory.png) |
| Products & Stock | Selling Prices | [UK prices](admin-acceptance/final-review/GB-selling-prices.png) · [Edit price](admin-acceptance/final-review/price-drawer-1440.png) |
| Products & Stock | Warehouses | [Warehouse list](admin-acceptance/final-review/GB-warehouses.png) · [Add warehouse](admin-acceptance/final-review/warehouse-drawer-1440.png) |
| Customers | Customer Inbox | [Inbox](admin-acceptance/final-review/GB-customer-inbox.png) |
| Customers | Customer Records | [Customer records](admin-acceptance/final-review/GB-customer-records.png) |
| Customers | Live chat | [Shared inbox](admin-acceptance/final-review/shared-live-chat.png) |
| Website | Discounts | [Local discounts](admin-acceptance/final-review/GB-discounts.png) |
| Website | Newsletter | [Subscriber records](admin-acceptance/final-review/shared-newsletter.png) |
| Website | Announcements | [Announcements](admin-acceptance/final-review/shared-announcements.png) |
| Website | Website Pages | [Editorial administration](admin-acceptance/final-review/shared-website-pages.png) |
| Website | Photos & Media | [Customer submissions](admin-acceptance/final-review/shared-photos-media.png) |
| Website | Reviews | [Review moderation](admin-acceptance/final-review/shared-reviews.png) |
| Website | Before & After | [Comparison moderation](admin-acceptance/final-review/shared-before-after.png) |
| Settings | Business Details | [Business details](admin-acceptance/final-review/shared-business-details.png) |
| Settings | Country Settings | [Local settings](admin-acceptance/final-review/GB-country-settings.png) |
| Settings | Payment Setup | [UK Stripe entry](admin-acceptance/final-review/GB-payment-setup.png) · [Bangladesh provider status](admin-acceptance/final-review/BD-payment-setup.png) |
| Settings | Delivery Setup | [Delivery services](admin-acceptance/final-review/GB-delivery-setup.png) |
| Settings | Couriers | [Courier list](admin-acceptance/final-review/GB-couriers.png) · [Add courier](admin-acceptance/final-review/courier-drawer-1440.png) |
| Settings | Tax Setup | [Tax status](admin-acceptance/final-review/GB-tax-setup.png) · [Tax draft](admin-acceptance/final-review/tax-drawer-1440.png) |
| Settings | Checkout settings | [Checkout preferences](admin-acceptance/final-review/shared-checkout-settings.png) |
| Settings | Store Policies | [Policy settings](admin-acceptance/final-review/shared-store-policies.png) |
| Settings | Team & Permissions | [Staff directory](admin-acceptance/final-review/shared-team-permissions.png) · [Invite](admin-acceptance/final-review/team-invite-1440.png) · [Access preview](admin-acceptance/final-review/team-permissions-1440.png) |
| Settings | Security | [Staff security](admin-acceptance/final-review/shared-security.png) |
| Settings | Order Emails | [Notification settings](admin-acceptance/final-review/shared-order-emails.png) |
| Settings | Activity History | [Activity history](admin-acceptance/final-review/shared-activity-history.png) |

Admin screenshots use synthetic data in the isolated QA environment and mask password values and guest codes. Screenshots of empty, populated and protected workspaces record what the desktop application showed at capture time.

[Signed-in tracking](admin-acceptance/final-review/workflows/account-tracking-768.png) · [Guest tracking](admin-acceptance/final-review/workflows/guest-tracking-390.png) · [Mobile packing](admin-acceptance/final-review/workflows/bd-packing-390.png) · [Mobile owner workflow](admin-acceptance/final-review/team-permissions-390.png)

## Connected workflows and observed database effects

| Flow | Backend connection | Observed result in isolated MongoDB |
|---|---|---|
| Catalogue → bag → checkout | Products, cart item and quote endpoints use country price and one eligible warehouse. Order placement validates the final quote transactionally. | UK and Bangladesh orders used their own currency. Incorrect totals and addresses were rejected. In the final-unit race, one order succeeded and the second was rejected. |
| Order → pick and pack → courier | Market-scoped packing, booking and shipment endpoints write the warehouse allocation and recorded courier event. | UK stock was **7 on hand / 1 held / 0 dispatched** after placement and packing. Handover changed it to **6 / 0 / 1**. Delivery left it unchanged. The Bangladesh check moved from **10 / 1 / 0** to **9 / 0 / 1** after handover. |
| Shipment → tracking and returns | Account orders or a protected guest lookup read the same order history. Return requests and inspections use the linked order and batch. | Duplicate handover was ignored. Booking failure, refused parcels and return-to-sender were retained accurately. A pre-dispatch cancellation released stock once. A returned unit went through physical receipt and inspection. |
| Payment → finance → refund | Signed provider events apply to the matching order and reference. Courier report and finance receipt use separate commands. Refund operations use the case and original payment. | Provider replay did not double-apply a payment or refund. An injected write failure rolled back the transaction. Bangladesh delivery stayed unpaid through the courier report. Bank transfer receipt and COD settlement required separate finance confirmation. Refund processing did not restore stock. |
| Tax and courier settings → checkout | Owner confirmation and revision checks protect the market settings endpoints. The tax approval is saved separately from the draft. Courier details are linked to delivery services. | A new draft left the approved rule unchanged. A stale approval was rejected. A new courier was saved inactive. No new tax rule or courier was activated in the review environment. |
| Staff role → navigation and API | The current verified session and assigned country roles are checked on protected API calls. Authentication emits the timestamp used in Team & Permissions. | Phase 2 covered MFA, invitation, recovery, revocation, cross-country failures and direct role checks. The current acceptance confirmed an order manager’s last sign-in and permission preview against backend grants. |

## Executed checks

- Frontend and backend TypeScript, ESLint and production builds passed.
- All 39 frontend content tests passed. The backend package regression suite passed authentication, stock and checkout concurrency, support, media and pricing.
- The isolated market checkout, delivery, staff security, signed payment events, full and partial refunds, credential isolation and clean catalogue checks passed.
- Fresh Chromium profiles with autofill settings enabled and disabled opened blank password and reason fields for the owner. UK order staff could view the courier area and could not add a courier. The saved credential vault from the original recording was unavailable.
- The running Admin covered 71 distinct route-and-market views at each of 1440, 1280, 1024, 768, 390 and 375 pixels after the country catalogue follow-up. The page scan recorded no page overflow or runtime exceptions. Scoped axe checks passed on the new tax and courier editors and the tested finance panels.
- Chromium completed UK and Bangladesh checkout, pickup, packing, courier booking, handover and delivery workflows. It also verified account and guest tracking, UK bank-transfer reporting and receipt entry, and round trips between orders, payments, returns and refunds.

## Outstanding decisions

| Priority | Dependency or limitation |
|---|---|
| Client access | The actual owner email, a provisioned owner account and approved verification email delivery are needed for sign-in to the clean review site. The private local environment is available for a supervised review. |
| Live payments | UK merchant verification, secure production credentials, confirmed HTTPS event delivery and actual provider rehearsals for card payments, refunds and payouts. Bangladesh requires an approved online gateway. UK live bank details and Bangladesh COD collection and settlement arrangements remain pending. |
| Live stock and delivery | Actual dispatch and return addresses, physical stock receipts, carrier rates and service areas. Courier booking currently uses authorised manual entry. Integrated carrier CSV, automated booking and multi-parcel shipping were not accepted as operational. |
| Taxes and policies | Adviser-confirmed rates and applicability, client-approved trading, returns and privacy policies, and approved Bangladesh prices. The owner may record approved UK inclusive tax treatment once supplied. |
| Verification breadth | Browser navigation and focused linked operations were exercised across the reachable pages. Retained editorial, moderation and customer record screens were reviewed without making a new write against every record type. Existing regressions cover selected writes. There was no production transaction or merchant connection test. |

## Source files changed for this pass

- Admin shell and workspaces — `app/src/pages/Admin.tsx`, `AdminFinalReview.css`, `AdminMarkets.tsx`, `AdminMarketDelivery.tsx`, `AdminStripeSettings.tsx`, `AdminStoreOperations.tsx`, `AdminReturns.tsx`, `MarketFinanceWorkspace.tsx`, `MarketRecords.tsx`, `StaffPanel.tsx`.
- Shared Admin components and access types — `app/src/components/admin/CountryRecordDrawer.tsx`, `OperationalWorkspace.tsx`, `OwnerConfirmationFields.tsx`, `SensitiveAccess.tsx`, `app/src/lib/adminMarkets.ts`.
- Backend environment and authentication — `backend/.env.example`, `backend/src/client-review.ts`, `app.module.ts`, `main.ts`, `health.controller.ts`, `backend/src/auth/auth.service.ts`, `jwt-auth.guard.ts`, `staff.controller.ts`, `sessions.service.ts`, `verification-mail.service.ts`.
- Commerce and preparation — `backend/src/commerce/market.controller.ts`, `market.service.ts`, `checkout-policy.service.ts`, `stripe-settings.service.ts`, `order-notifications.service.ts`, `backend/scripts/import-products.cjs`, `prepare-client-review.cjs`, `create-admin.cjs`.
- Validation — `backend/test/final-client-review.cjs`, `backend/test/phase2-security.cjs`, `app/scripts/final-admin-browser-qa.mjs`, `final-autofill-browser-qa.mjs`, `stage3-orders-browser-qa.mjs`, `stage4-finance-browser-qa.mjs`.

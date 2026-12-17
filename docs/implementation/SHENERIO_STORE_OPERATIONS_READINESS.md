# SHENERIO London operational readiness

## Review environment

- [Admin portal](http://localhost:3000/#/admin)
- [API health](http://localhost:4000/api/v1/health)
- [Client questionnaire](../client/SHENERIO_STORE_OPERATIONS_QUESTIONNAIRE.md)
- [Live checkout decisions](../client/SHENERIO_LIVE_CHECKOUT_DECISIONS.md)
- [Admin operations guide](../operations/SHENERIO_ADMIN_OPERATIONS_GUIDE.md)

Start the API from `backend` with Node 24, the existing private `.env`, `npm run build` and `npm start`. Start the storefront from `app` using `npm run dev -- --port 3000`. The Atlas API health check passed in the main local environment. Write tests use a disposable MongoDB replica set and separate frontend/API ports.

## Readiness by workflow

| Workflow | Status | Evidence or dependency |
|---|---|---|
| Product management, bags and existing storefront | Implemented & Tested | Reuses the existing SKU product editor, product catalogue, shopping bag, checkout and account navigation. Product names, prices and stock continue to come from stored records. |
| Central store settings | Implemented & Tested | Owners change business details, delivery, payment availability, checkout fields, inventory, tax records, policies and notification selections. Section versions prevent stale saves. |
| Account and guest checkout | Implemented & Tested in sandbox | Account checkout remains the default. Guest checkout is optional. Contact details, billing address, notes and discounts are validated on the server. Approved terms can be required by revision. |
| Shipping | Implemented & Tested in sandbox | Country opt-in, named services, GBP rates, free-over threshold, fees, subtotal bounds, postcode prefixes, and weight limits based on recorded product weights. Actual UK and Bangladesh rates and exclusions need approval. |
| Catalogue stock and location allocation | Implemented & Tested | Stock receipts, adjustments, lot/expiry metadata, unsellable counters, location transfers, low-stock threshold, CSV and stock history use MongoDB. Fulfilment consumes reserved stock once and cancellation releases it once. |
| Dispatch and tracking | Implemented & Tested in sandbox | Staff assign an eligible courier and location, record tracking, dispatch and confirm verified delivery. Courier APIs are unconnected. |
| Returns and cancellations | Implemented & Tested in sandbox | Customer or staff requests, authorisation, receipt, inspection and explicit stock disposition. An owner can approve a refund within the confirmed order balance. Sandbox settlement is labelled and kept out of live revenue. |
| Staff, exports and audit | Implemented & Tested | Existing role-based sign-in is reused. Owner password verification is required for settings, policy publication, staff access, refund approval and subscriber export. Role changes revoke stored sessions. |
| Policies and customer obligations | Awaiting Client Confirmation | The owner can publish an approved saved draft with a legal review reference. SHENERIO must supply and approve the real seller details, terms, privacy and returns copy. |
| Live card, COD, bank transfer and refunds | Awaiting External Configuration and Client Confirmation | Card checkout requires a supported, verified merchant integration. Live COD and bank transfer require approved reconciliation and activation. No raw card details are accepted. Real refund settlement remains unavailable. |
| Tax, currencies and invoicing | Awaiting Client Confirmation | Tax and duty information can be recorded privately. Calculation and invoices require approved business rules and an implementation based on those rules. GBP is the sole active currency. |
| Order notifications | Awaiting External Configuration | Admin choices feed an opt-in SMTP outbox for supported production dispatch, delivery and cancellation events. SMTP acceptance is tracked separately from inbox delivery. Live placement, payment and refund emails depend on their live event providers. |
| Enquiries, chat, newsletter and media | Implemented & Tested | Uses the existing contact, support, subscription and moderation modules, with an owner-protected subscriber export. |
| Operational reporting | Implemented & Tested | Existing Analytics and Audit logs plus production or sandbox workload counts, inventory snapshot and movement history. |
| Remaining inventory and commerce depth | Not Implemented | Variants linked under one product, automatic lot expiry and FIFO, automatic refunds, address lookup, FX, invoicing and courier integrations remain follow-up work. Lot and expiry are movement records. Refunds use a staff-reviewed amount and a server-enforced cap. |

## Validation

| Check | Result |
|---|---|
| Frontend TypeScript, production build and ESLint | Passed. Vite reports a large Admin bundle warning. |
| Frontend content and validation tests | 38 passed. |
| Backend TypeScript build and ESLint | Passed. |
| Existing backend regression suite | Passed for pricing, registration, login, logout, products, contact, newsletter, chat, password reset, concurrent checkout, cancellation and private media. |
| Existing checkout and admin API regressions | Phase 10 checkout and admin refinement suites passed. |
| Store operations API integration | Passed for owner and staff restrictions, audit privacy, settings revisions, UK and disabled Bangladesh, postal and weight limits, test card and COD, transfers, reserved stock, dispatch, verified delivery, returns, capped refund approval, sandbox settlement, reviewed policy and versioned guest terms acceptance, and authorised export. |
| Isolated settings persistence | Saved business settings, restarted the API process, and read the exact value and revision back. |
| Chromium operational journey | Staff created and stocked a product. A mobile shopper added it to the bag, confirmed Bangladesh was blocked, placed a server-priced UK test order and later saw tracking and requested a return. Staff assigned a courier and location, dispatched and confirmed delivery. |
| Responsive Admin settings | 1440px, 768px and 390px. Scoped automated accessibility checks returned no findings. |
| Main local services | Storefront returned HTTP 200 and the API confirmed its Atlas connection. The test dataset was isolated. |

Run the operations regression with `node test/store-operations.cjs` from `backend`, pointing `QA_API_URL` and `MONGODB_URI` at the disposable local operations replica set. It refuses to run against the Atlas API. Live charging, refunds, courier APIs and order email delivery were outside the test environment.

## Operational and security details

- Central configuration is in the existing `commerce_settings` collection. Older approved shipping rules and COD settings remain readable before the corresponding central section is saved. The dedicated Shipping screen takes over once saved. Older sandbox orders retain their stock treatment and history.
- `store_policies` holds reviewed publication snapshots. `order_returns` holds requests and dispositions. Inventory movements use the existing event ledger, and managed orders reserve product stock until dispatch. `stockByLocation` tracks warehouse allocations within the existing stock total.
- `owner_confirmation_attempts` is rate limited per owner and expires. Audits include actor, reason, time, and prior and new non-secret values. Bank transfer instructions are excluded from audit copies. Commerce reports and public order views exclude administrative notes and payment secrets.
- `order_notification_jobs` keeps one job per order and event. The worker stays off by default and skips sandbox orders. Activating it requires `ORDER_MAIL_ENABLED`, an approved `ORDER_MAIL_FROM`, and the configured SMTP account. Ambiguous sends are held for review. No message was sent as part of this work.
- The new delivery editor treats “over £50” as strictly greater than £50 on the pre-discount merchandise subtotal. Approved fees may remain payable. Confirm this interpretation and exclusions with the client before launch.

## API changes

| Method | Route beneath `/api/v1` | Purpose |
|---|---|---|
| GET / PUT | `/admin/store-operations/settings/:section` | Read or save versioned owner settings |
| GET | `/admin/store-operations/dispatch-options` | Eligible couriers and fulfilment locations |
| GET | `/admin/store-operations/inventory-locations`, `/inventory-report`, `/workload` under the store operations prefix | Location list, stock export data and environment-specific workload |
| POST | `/admin/products/:id/transfer` | Transfer units between stock locations |
| GET | `/admin/returns` | Staff list of cases by environment |
| POST | `/orders/:id/returns`, `/admin/orders/:id/returns` | Request or record a cancellation or return |
| POST | `/admin/returns/:id/action` | Advance a tracked case |
| GET / POST | `/store-policies/:topic`, `/admin/store-policies/:topic/publish` | Read public copy or publish reviewed draft |
| POST | `/admin/subscribers/export` | Owner-confirmed CSV export, replacing the old GET |
| Updated | Checkout options, delivery availability, quote, create order, fulfilment, staff and inventory endpoints | Enforce the new settings and audit rules |

## Source files

- Admin files include `Admin.tsx`, `AdminOrders.tsx`, `AdminProductEditor.tsx`, `AdminStoreOperations.tsx`, `AdminStoreOperations.css`, `AdminOperationsWorkload.tsx`, `AdminReturns.tsx`, `ManagementPanel.tsx`, and `StaffPanel.tsx` in `app/src/pages`. Also `app/src/components/admin/AdminProductCatalog.tsx` and `app/src/lib/adminAccess.ts`.
- Storefront operations use `app/src/pages/Account.tsx`, `CustomerAccount.css`, `Checkout.tsx`, and `CustomerInformation.tsx`, plus `app/src/lib/checkout.ts`. The editorial storefront design needs no migration.
- Backend changes include `backend/src/commerce/store-settings.ts`, `store-settings.service.ts`, `store-settings.controller.ts`, `store-policy.controller.ts`, `returns.controller.ts`, `order-notifications.service.ts`, `order-management.service.ts`, `checkout-access.guard.ts`, `checkout-policy.service.ts`, `checkout-settings.controller.ts`, `checkout.controller.ts`, `commerce.module.ts`, `commerce.controller.ts`, `commerce.service.ts`, `management.controller.ts`, `analytics.controller.ts`, `bag.service.ts` and `product.schema.ts`. Also `backend/src/auth/owner-confirmation.service.ts`, `auth.module.ts`, `staff.controller.ts`, `backend/src/support/support.controller.ts`, and `backend/.env.example`.
- Tests and handover include `backend/test/store-operations.cjs`, `backend/test/concurrency.cjs`, `backend/test/admin-refinement.cjs`, and the client and operations documents linked above.

## Launch decisions

Confirm launch countries, priced delivery and service areas, courier and warehouse details, actual stock and packaging, merchant payments and collection rules, tax and duties, reviewed policies, the order sender and the responsible staff. Approve a real payment and fulfilment rehearsal before activation.

# SHENERIO London Phase 2 staff security and Admin UX

Phase 2 extends the existing portal, common sign-in page, market records and MongoDB audit log. The first desktop review used the 36.9-second Admin recording. In the reviewed footage, market dashboards included long catalogue and stock forms, and the Payment Methods view repeated shipping controls. Each dashboard now gives staff a shorter operational overview and links to the relevant workspaces. Stock receipts open in a drawer, shipping has a setup checklist, and the payment screen explains the next action for each requested method. The approved storefront design and Phase 1 catalogue pricing are preserved.

## Implementation status

| Feature | Status | Evidence and boundaries |
| --- | --- | --- |
| Staff and owner sign-in | Implemented and tested | Password plus email code. Password-only sessions are rejected. Codes expire, lock after the attempt limit and can only be consumed once. Password attempts are rate limited. |
| Staff provisioning | Implemented and tested | Owner-confirmed individual invitations, one-use links, market role preview, password chosen by the recipient, suspension, reactivation, recovery and session revocation. Role and country changes revoke the affected sessions and pending codes. |
| Market authorization | Implemented and tested | Department capabilities and country assignments are independent. Server checks cover direct record IDs, nested mutations, search, exports and legacy Admin routes. Single-market accounts enter that workspace with the country selector locked. |
| Sensitive information | Implemented and tested | Market order responses omit customer contact and address fields. Customer lists are masked. Owners verify their password for protected views. Other staff verify their password and a fresh email OTP, scoped to the current session. The unlock expires after five minutes. |
| Finance and audit | Implemented and tested | Separate GBP and BDT summaries, protected reconciliation, local sandbox refund approval and scoped audit. Sandbox transactions are excluded from confirmed revenue. Production refund approval is owner-only. |
| Operational administration | Partially implemented | Scoped orders, stock, price entry, enquiry status, payment reports, reconciliation and promotion drafts are available. The owner uses Global administration for the full returns intake workflow and legacy chat, newsletter and customer-content tooling. |
| Production services | Awaiting external configuration | Production SMTP delivery, merchant accounts, Bangladesh COD settlement, approved couriers and shipping rates, BDT product prices and applicable taxes still require operational approval or configuration. |
| Live settlement and market exports | Not implemented | Payment records and settlement workflows support existing sandbox activity. Bulk newsletter export is restricted to an owner with verified access. No bulk market customer export was added. |

## Role and market permissions

| Role | Read | Write or approve |
| --- | --- | --- |
| Owner / Super Admin | Both markets, sensitive records after verification, global finance and audit | Global catalogue and settings, staff lifecycle, local prices and stock, shipping and payment configuration, promotion approval and production refund approval |
| Operations Manager | Orders, fulfilment, verified stock, shipping and enquiry queue in assigned markets | Order status and dispatch, warehouses, receipt and stock adjustments |
| Inventory Manager | Domestic stock, lots, locations and shipping readiness | Physical receipt and stock adjustment |
| Product Manager | Catalogue and private ingredient drafts for assigned markets | Approved local prices |
| Order Manager | Domestic orders and shipping | Order status and dispatch |
| Customer Support | Local order status, masked customers and enquiry queue | Resolve and reopen domestic enquiries |
| Finance Manager | Local financial totals and protected reconciliation | Sandbox COD collection and sandbox refund approval or settlement in the assigned market |
| Marketing Manager | Local promotions | Draft local promotions. Owner approval is required for redemption. |
| Restricted Developer | Setup status for assigned markets | Read-only |
| Customer or visitor | Their own account and public storefront, as applicable | No Admin access |

Delivery addresses are available only to the owner and authorised order or operations staff after verification. Full enquiry details require the relevant support permission and verification. Existing staff with legacy role names can receive scoped assignments. The owner can expressly delegate Global administration to an existing Administrator account for permitted non-financial management. Global finance and staff provisioning remain owner-controlled.

## Authentication and recovery

New role and country assignments take effect on the server and revoke existing sessions. Staff invitations expire after 24 hours and are stored as hashes. Active staff recover through an owner-verified recovery action, which revokes earlier credentials before issuing a replacement link. Owner recovery uses the offline operator script and requires verified SMTP. The operator can supply a verified replacement address or password via the private recovery environment. A fresh password and email OTP sign-in is still required. Staff email delivery was tested with the isolated transport. Production inbox delivery requires configured SMTP and a verified sender.

## Verification

- The Phase 2 API suite used synthetic owner, UK operations, Bangladesh operations, UK inventory, Bangladesh orders, support, finance, marketing, developer and ordinary customer accounts, plus anonymous requests. Tests exercised invitation acceptance and replay rejection, recovery, password lockout, revocation, wrong-market order and stock requests, forgery rejection, unauthorised exports, protected addresses and audit records.
- Browser testing used the actual shared sign-in and email code flow. It exercised the Admin market selector, scoped order details, sensitive verification, stock receipt drawer, shipping, payment readiness and the invitation form. Desktop, tablet and phone checks covered 1440, 1280, 1024, 768, 390 and 375px. The 46 browser checks recorded no page overflow. The 18 axe scans reported zero automated violations. The staff browser flow required a fresh OTP in the original session before revealing an address.
- Frontend TypeScript, lint, build and 38 content tests were run. Backend TypeScript, lint, default API regressions, administrator MFA, OTP and password-recovery suites passed. Analytics QA passed for confirmed sales, refunds, sandbox exclusion, dates, privacy and the rendered KPI chart. The existing Vite warning for the size of the Admin bundle remains.
- Live SMTP, payment settlement, courier booking and production data access were outside the isolated QA run. Code and evidence are local to this workspace.

## Browser captures

| Screen | Desktop | Phone |
| --- | --- | --- |
| Owner All Markets | [Desktop](phase-2-security/owner-all-markets-1440.png) | [Phone](phase-2-security/owner-all-markets-390.png) |
| Owner UK dashboard | [Desktop](phase-2-security/owner-uk-dashboard.png) | |
| UK staff dashboard | [Desktop](phase-2-security/gb-staff-dashboard-1440.png) | [Phone](phase-2-security/gb-staff-dashboard-390.png) |
| Bangladesh staff dashboard | [Desktop](phase-2-security/bd-staff-dashboard-1440.png) | [Phone](phase-2-security/bd-staff-dashboard-390.png) |
| Inventory | [Desktop](phase-2-security/inventory-1440.png) | [Phone](phase-2-security/inventory-390.png) |
| Shipping | [Desktop](phase-2-security/shipping-1440.png) | [Phone](phase-2-security/shipping-390.png) |
| Payment Methods | [Desktop](phase-2-security/payments-1440.png) | [Phone](phase-2-security/payments-390.png) |
| Staff directory | [Desktop](phase-2-security/staff-1440.png) | [Phone](phase-2-security/staff-390.png) |

[Stock receipt drawer](phase-2-security/receive-stock-drawer.png) · [Staff invitation screen](phase-2-security/staff-invite-preview.png) · [Browser results](phase-2-security/browser-results.json)

## Exact source files modified for Phase 2

```text
app/scripts/phase2-security-browser-qa.mjs
app/src/components/admin/SensitiveAccess.tsx
app/src/lib/adminMarkets.ts
app/src/lib/api.ts
app/src/pages/AccountAction.tsx
app/src/pages/Admin.tsx
app/src/pages/AdminMarkets.tsx
app/src/pages/AdminOrders.tsx
app/src/pages/MarketRecords.tsx
app/src/pages/StaffPanel.tsx
app/src/pages/StaffSecurity.css
backend/scripts/auth-recovery.cjs
backend/src/auth/auth.controller.ts
backend/src/auth/auth.module.ts
backend/src/auth/auth.service.ts
backend/src/auth/jwt-auth.guard.ts
backend/src/auth/market-permissions.ts
backend/src/auth/otp.service.ts
backend/src/auth/owner-confirmation.service.ts
backend/src/auth/password-recovery.service.ts
backend/src/auth/sessions.service.ts
backend/src/auth/staff-invitations.service.ts
backend/src/auth/staff.controller.ts
backend/src/auth/verification-mail.service.ts
backend/src/commerce/commerce.controller.ts
backend/src/commerce/commerce.service.ts
backend/src/commerce/customer-assets.controller.ts
backend/src/commerce/management.controller.ts
backend/src/commerce/market.controller.ts
backend/src/commerce/market.service.ts
backend/src/commerce/order-management.service.ts
backend/src/commerce/returns.controller.ts
backend/src/main.ts
backend/src/users/schemas/user.schema.ts
backend/test/administrator-login.cjs
backend/test/analytics.cjs
backend/test/concurrency.cjs
backend/test/markets.cjs
backend/test/otp-security.cjs
backend/test/phase2-security.cjs
backend/test/products.cjs
backend/test/support.cjs
```

The workspace also contains Phase 1 source and evidence from the preceding task.

# SHENERIO London · Backend and Admin handover

This work follows the eight-page SHENERIO.pdf from Naim Hasan. The confirmed opening allocations remain plans until staff verify a local receipt. The UK prices are £24.90 for Target Serum and £29.90 for Radiance Cream. Bangladesh prices remain independently configured in BDT. No exchange rates or live delivery prices were added.

## Operational coverage

| Area | Available now | Before production |
| --- | --- | --- |
| Markets and catalogue | Separate GBP and BDT prices and stock. Product managers can draft descriptions and images for their market. The owner reviews and publishes changes or restores the base listing. | Enter approved BDT prices, confirm the opening receipts, and review local product content and packaging. |
| Checkout and inventory | Guest and account checkout, local postcodes and stock checks, server-calculated totals, atomic reservations and cancellation, and manual tracking. The approved storefront design is retained. | Approve the warehouse addresses, courier services, rates, areas, estimates and UK free-delivery basis. |
| Bangladesh COD | Sandbox orders remain unpaid through dispatch and delivery. Authorised finance staff compare the courier report against the delivery record and enter its reference, currency amount and settlement date. Retries and conflicting evidence are handled separately. | Confirm the local courier and collection partner, approved terms and charges, and actual settlement evidence. |
| Returns and refunds | Guests can use their private order code to track an order or submit a request. Signed-in customers see request status in their orders. Local staff can record and inspect requests. Finance can approve and record sandbox refunds after verification. Inventory staff can release quarantined returns only into their traced original, unexpired batch. | Publish reviewed policies and approve the courier return process. A production refund needs verified settlement. |
| Card and online payments | Adapter contract, allowlisted hosted redirects, idempotent hosted-session and refund requests, signed webhook verification, market and currency matching, exact approved refund matching and duplicate-event protection. The test adapter was exercised against its own isolated database. | Integrate each owner-approved provider and verify actual hosted payments, merchant settlement and refunds. Bank transfer requires approved instructions and cleared-funds verification. |
| Notifications | Existing outbox captures sandbox order, payment, tracking, cancellation and refund messages for synthetic addresses. New guest receipts include the access code. | Verify the sending identity, deliverability and reply handling. SMS needs an approved provider. |
| Administration and security | Market-scoped Orders, Returns, Products, Shipping, Payment Methods and Launch Readiness. Staff sign-in and existing verification rules remain in place. Administrative changes and financial actions are audited. | Confirm the named operating teams, the owner-controlled hosting and security settings, and the production backup and restore procedure. |

Both postal formats are validated locally. Carrier-specific eligibility is evaluated against configured areas. Confirming that a real address exists and can receive a shipment requires courier data. [United Kingdom addressing guide](https://www.upu.int/UPU/media/upu/PostalEntitiesFiles/addressingUnit/gbrEn.pdf) · [Bangladesh addressing guide](https://www.upu.int/UPU/media/upu/PostalEntitiesFiles/addressingUnit/bgdEn.pdf)

Guest lookup needs the new order reference and private access code. The code is issued on the receipt and kept out of URLs and the order database. Older guest orders without an issued code continue through Customer Care. Rotating the signing secret invalidates existing guest codes.

## Verification

- Backend and frontend builds, TypeScript and ESLint passed. The existing Vite warning for the size of the Admin bundle remains.
- The frontend content suite passed all 39 tests. The backend core, email verification and password recovery suites passed on an isolated local MongoDB replica.
- The market integration suite tested concurrent stock reservations, cancelled stock release, BDT pricing blocks, market access, staff MFA, owner-only publication, guest credential scoping, staff inspection, exact COD settlement evidence, sandbox notification capture, and duplicate payment and refund events. Production-shaped adapter fixtures ran in a separate local probe database.
- All 13 Chromium screen checks passed with zero axe violations and no horizontal overflow. The UK sandbox card and Bangladesh sandbox COD journeys also passed, along with country switching, guest cancellation and return status, Launch Readiness, the listing editor and staff returns. The checks used 1440, 768, 390 and 375px widths.

## Review and activation

- [Private local Admin](http://localhost:3084/#/admin) · Choose **Launch readiness** from the navigation.
- [Local checkout](http://localhost:3084/#/checkout) · [Guest order lookup](http://localhost:3084/#/order-tracking) · [Isolated API health](http://localhost:4084/api/v1/health)
- Synthetic checkout requires an isolated loopback QA database and a non-production server. This preview is local. A hosted staging or production rehearsal was outside this run. No push, deployment, live selling or customer-data migration was performed.
- The owner can record prices, stock, shipping, approved copy, policies, team assignments and support details in Admin. Production activation still requires approved providers, applicable tax and duties, a verified sender, delivery and payment rehearsals, final asset approvals and written owner sign-off.

## Reproducing the checks

Run `npm run build` and `npm run lint` in both applications, `npm run test:content` in the frontend and `npm test`, `npm run test:otp` and `npm run test:recovery` in the backend with a fresh isolated regression database. The phase integration and browser scripts below use the dedicated Phase 3 loopback ports and synthetic fixtures. Keep test credentials and captured email under the ignored `tmp/` directory.

- [Market integration test](../../backend/test/phase3-checkout.cjs)
- [Browser journey test](../../app/scripts/backend-completion-browser-qa.mjs)

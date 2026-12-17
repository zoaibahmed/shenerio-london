# SHENERIO London Phase 1 market implementation

The existing React storefront, NestJS services and MongoDB records support two domestic markets through one Admin Portal. The implementation reuses the product catalogue, guest and account bags, checkout rules, sandbox payment adapter, order management, customer returns, audit log and owner password confirmation. It retains the storefront’s approved layouts and assets.

## Confirmed product and inventory records

| Product | UK selling price | Bangladesh selling price | UK planned | Bangladesh planned | Planned expiry |
| --- | ---: | --- | ---: | ---: | --- |
| LUMICLEAR Target Serum | £24.90 | Awaiting approval | 1,500 | 1,500 | 14 May 2029 |
| LUMICLEAR Radiance Cream | £29.90 | Awaiting approval | 2,500 | 2,500 | 13 May 2029 |
| Total | | | 4,000 | 4,000 | |

The idempotent, owner-confirmed **Import confirmed information** action updates the two original catalogue records by stable slug without recreating products. It records the UK price audit, both allocations, SHENERIO LIMITED trading as SHENERIO, UK registration number 15736136, and both INCI drafts from section 15, pages 5–6 of the client PDF. The product routes and SKUs stay stable. Manufacturer packaging verification is a separate publication approval. The import creates zero sellable units and leaves the official BDT prices unset.

## Admin and fulfilment

- The header has All Markets, United Kingdom and Bangladesh views. All Markets shows independent GBP and BDT revenue, production and sandbox order data, fulfilment, outstanding payments, planned and available units, low stock, enquiries and returns. Confirmed revenue uses paid net merchandise sales and deducts verified refunds. Sandbox orders are excluded. The sidebar provides access to the existing global administration.
- A warehouse belongs to one market and records its physical address, stock location, domestic eligibility, active state and team. Staff record receipts by warehouse, lot and expiry, and can verify quarantined units, quarantine available units or mark quarantined units damaged. Adjustments require reasons and produce audit events. The dashboard keeps planned, received, verified, reserved, available, damaged, quarantined and dispatched counts separate.
- A market checkout recalculates prices and delivery server-side and reserves eligible batches from one active domestic warehouse in MongoDB. Dispatch deducts the original reserved units. Cancellation releases them once. Expired and quarantined units are excluded. Managed returns can be quarantined or marked damaged in the originating warehouse. Releasing a returned item for resale requires a separately verified batch and expiry.
- Fulfilment supports a configured domestic service and manual courier tracking. The market settings store local-currency delivery amounts and an inactive tax draft. Payment capabilities show their review or provider status. Production payments and tax calculation are still disabled.
- The scoped order workspace reuses order filtering, details, status transitions and tracking. Existing legacy orders keep their stored amounts and currencies. Records with a recognised legacy country are attributed to that market for operational reporting. Legacy GBP financial reports exclude BDT revenue.

## Security and launch dependencies

The global owner assigns country and role independently via **Global administration → Staff & permissions → Assign markets**. The Market Staff base role cannot access unrestricted Admin APIs. Protected market endpoints enforce country and capability for views and writes. Owner password confirmation protects onboarding, local delivery settings and team assignments. Customer-facing responses omit domestic warehouse and batch allocation identifiers. Detailed staff MFA is deferred to the dedicated security phase.

Both markets still require warehouse addresses, verified commercial receipts and batches, couriers, rates and estimates, merchant providers, approved VAT/tax/duties, reviewed terms and returns/cancellation policies, customer-care and registered-office details, production email/SMS senders, official assets and publication approval. Bangladesh also needs approved BDT prices for both products and a verified cash-on-delivery partner. Scoped support and return counts appear in the market dashboard. Full case management remains in Global administration. Automatic currency conversion, live payment and cash-on-delivery integration, consolidated accounting and live tax computation are outside this phase. Legacy UK sandbox checkout remains available in sandbox environments with no local UK settings. Set `MARKET_COMMERCE_ENABLED=true` to require the domestic lot model there as well.

## MongoDB changes

| Record | Additions |
| --- | --- |
| `market_products` | Unique market and product pair, local minor-unit price, planned quantity and expiry, private INCI draft and verification state |
| `market_warehouses` | Unique market and warehouse reference, domestic address, stock location, team and eligibility |
| `market_stock_lots` | Unique market, product, warehouse and batch, expiry, physical and verified receipt counters, reservations and dispatch |
| `market_settings`, `market_staff` | Market delivery, sandbox and tax draft, plus owner-managed per-market staff roles |
| `orders`, `order_returns`, `enquiries` | New orders snapshot market, currency and domestic stock allocation. New returns and contact enquiries carry market attribution |
| `commerce_settings`, `audit_logs` | Owner-confirmed import marker, company identity and market-scoped operational audit entries |

## Local verification

- **Frontend** passed TypeScript, ESLint, production build and 38 content tests. Vite still reports the Admin chunk size warning.
- **Backend** passed TypeScript build, ESLint, standard API regression tests and the store-operations regression. The Phase 1 integration test used disposable MongoDB replica sets.
- **Commerce integration** verified stable catalogue IDs, audit and private INCI import, original legacy GBP prices on historical orders, zero sellable stock before receipt, cross-market warehouse and role enforcement, expired batch rejection, guest and claimed account bags, UK sandbox checkout, concurrency, dispatch, cancellation, and zero confirmed revenue from sandbox orders. A separate synthetic SKU verified a BDT sandbox order with a Bangladesh warehouse and a BDT delivery charge. The two official Bangladesh prices stayed empty.
- **Browser QA** exercised all three market views at 1440, 1024, 768, 390 and 375px without page overflow or runtime errors. Scoped order details, Escape dismissal, private ingredient drafts, staff assignments, navigation to Global administration and the phone checkout journey worked. The phone journey showed GBP, blocked unpriced BDT, then returned to GBP and placed a sandbox guest order. Automated Axe checks reported zero violations in the six desktop and phone market views. The screenshots show isolated QA data.

## Review evidence

| View | Desktop | Phone |
| --- | --- | --- |
| All Markets | [1440px](phase-1-markets/all-1440.png) | [390px](phase-1-markets/all-390.png) |
| United Kingdom | [1440px](phase-1-markets/gb-1440.png) | [390px](phase-1-markets/gb-390.png) |
| Bangladesh | [1440px](phase-1-markets/bd-1440.png) | [390px](phase-1-markets/bd-390.png) |

The Phase 1 API suite is `backend/test/markets.cjs`. It requires a fresh local replica and local QA API, both verified by its safeguards. The browser suite is `app/scripts/phase1-market-browser-qa.mjs`. It uses the separate screenshot dataset and saves viewport and automated accessibility results to `phase-1-markets/browser-results.json`.

Database writes and the owner import were limited to the isolated local QA replicas. All source changes remain local.

## Exact source files changed

- `app/scripts/client-source.test.mjs`
- `app/scripts/phase1-market-browser-qa.mjs`
- `app/src/components/admin/admin-format.ts`
- `app/src/components/CartDrawer.tsx`
- `app/src/components/CountrySelector.tsx`
- `app/src/components/DemoConversation.tsx`
- `app/src/components/HomeEditorial.tsx`
- `app/src/components/SearchOverlay.tsx`
- `app/src/context/AuthContext.tsx`
- `app/src/context/CartContext.tsx`
- `app/src/data/customerCare.ts`
- `app/src/data/products.ts`
- `app/src/lib/adminMarkets.ts`
- `app/src/lib/api.ts`
- `app/src/lib/checkout.ts`
- `app/src/pages/Account.tsx`
- `app/src/pages/Admin.tsx`
- `app/src/pages/AdminMarkets.css`
- `app/src/pages/AdminMarkets.tsx`
- `app/src/pages/AdminOrders.tsx`
- `app/src/pages/AdminReturns.tsx`
- `app/src/pages/AdminStoreOperations.tsx`
- `app/src/pages/Checkout.tsx`
- `app/src/pages/Contact.tsx`
- `app/src/pages/Home.tsx`
- `app/src/pages/JournalArticle.tsx`
- `app/src/pages/Product.tsx`
- `app/src/pages/Ritual.tsx`
- `app/src/pages/Shop.tsx`
- `app/src/pages/StaffPanel.tsx`
- `backend/.env.example`
- `backend/scripts/import-products.cjs`
- `backend/src/auth/staff.controller.ts`
- `backend/src/commerce/analytics.controller.ts`
- `backend/src/commerce/bag.service.ts`
- `backend/src/commerce/checkout-policy.service.ts`
- `backend/src/commerce/checkout-settings.controller.ts`
- `backend/src/commerce/checkout.controller.ts`
- `backend/src/commerce/commerce.controller.ts`
- `backend/src/commerce/commerce.module.ts`
- `backend/src/commerce/commerce.service.ts`
- `backend/src/commerce/confirmed-inci.ts`
- `backend/src/commerce/management.controller.ts`
- `backend/src/commerce/market.controller.ts`
- `backend/src/commerce/market.service.ts`
- `backend/src/commerce/markets.ts`
- `backend/src/commerce/order-management.service.ts`
- `backend/src/commerce/pricing.ts`
- `backend/src/commerce/returns.controller.ts`
- `backend/src/commerce/store-settings.ts`
- `backend/src/support/support.controller.ts`
- `backend/test/markets.cjs`
- `backend/test/store-operations.cjs`

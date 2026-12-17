# SHENERIO Admin workflow and usability audit

## Main finding

SHENERIO has one admin portal with four views. **All markets** is the owner's summary, **United Kingdom** and **Bangladesh** run each country's daily work, and **Global administration** manages shared products, content, staff, and older store-wide settings. Several screens have the same name across views even though they read or update different records. This is most consequential for Inventory, Products, Shipping, Payment methods, and Promotions.

The owner should be able to answer three questions without opening a second page. Which country am I working in? What will this action change? Can a customer use that change now? Today the country selector, breadcrumbs, form help, and action labels answer those questions inconsistently.

## Findings to fix first

| Priority | What I found | Change that would make it clearer |
| --- | --- | --- |
| High · Storefront stock | The older Global Inventory tools update a product's shared count. Country Inventory receives stock into warehouse batches. Managed storefront checkout uses the country batches. The older checkout regression failed at Add to Bag when it seeded only the shared count. | Lead day-to-day staff to country Inventory. Label the old tools as older stock records and explain what they affect. Place **Receive stock** beside each country product. |
| High · Two meanings of available | In the isolated UK data, one product showed **145** units available in country Admin across warehouses and **10** on the product API. A single warehouse must be able to fulfil the bag, so the product API uses the largest eligible warehouse's available quantity. A mixed bag can still fail if its products are split between warehouses. | Show **Total across warehouses** and **Most one warehouse can ship** separately. Show per-location quantities and the reason a bag cannot be shipped. |
| High · Cash payment handoff | The order detail tells staff to reconcile a cash collection under **Payment methods**. The action lives under **Payments**, behind identity verification. **Payment methods** holds setup. | Place an **Open cash payment record** link in the order. Use **Payments received** and **Payment setup** as distinct page names. |
| High · Live versus saved | Country delivery, cash on delivery, pricing, and other settings can be saved, but the current country checkout path requires isolated test mode. A provider interface and signed event handling exist. Live charging, live cash reconciliation and provider refunds still need approved integrations and launch work. | Show **Saved for testing**, **Ready for approval**, or **Live** beside the specific action. Explain what is missing before opening a setup form. |
| High · Missing next step | Inventory movements include order and return references in the API. The movement table omits those references, and the order picking list does not open the corresponding stock batch. Returns staff must leave a case and find the held stock themselves. | Link **Product → Stock → Batch → Order or Return** both ways, retaining the selected country. Show links only when the role can open that record. |
| Medium · Lists that look complete | Country enquiries, payment records, promotion drafts and stock movement history stop at 50 records. Some cards show totals across all matching records. A staff member can click a count and be unable to reach older matches. | Show **Showing the latest 50** until search and pagination are available. Add exact order reference or batch search where people use it. |
| Medium · Mobile and repeated controls | Country Inventory starts with a wide stock table. Orders shows a row of summary cards and many order views before the search field and records. Smaller management pages use short generic lists or a largely empty panel, and important fields are hidden in disclosures at different positions. | Put the main task and search first. Show compact product or order rows on phones, with **Show details** for the remaining figures. Use one pattern for opening a record, saving, reporting errors, and returning to the list. |
| Medium · Scope and reporting | Global sales reporting is in GBP and filters paid sales accordingly. Country reports use local currency. Opening Global administration still shows **All markets** in the selector, which makes the difference easy to miss. | Display **Shared settings** or the named market prominently. Label the sales currency and scope next to each total. Keep an easy path to both country reports. |
| Medium · Work counts | Dashboard **To fulfil** counts pending and processing orders. **Ready for packing** applies a narrower rule that checks payment or cash-on-delivery eligibility. | Label the first count **Open orders**. Use **Ready to pack** for the smaller actionable figure. |
| Medium · Permissions are hard to predict | Staff permissions explain roles, but the directory separates country roles from certain global functions. A country Marketing role can edit promotion drafts. Its label alone can suggest access to newsletters or announcements, which live in the shared workspace. | Show a short **Can do / Needs owner approval** list by country in each staff record. Use concrete actions such as **Edit Bangladesh price** or **Approve a promotion**. |

## What is connected to stock

| Step | What the system actually does | What the admin currently tells staff |
| --- | --- | --- |
| Add a product | Global Products creates or edits the shared item, product code, photographs and visibility. Country Products can hold approved description and image overrides. | **Products** looks similar in both views. A local draft and a shared published product have separate approval paths. |
| Set a selling price | Market pricing saves a price in the selected country's currency. A UK price does not supply a Bangladesh price. The storefront and server quote use the selected market. | A separate page is required. A clear **Set price in Bangladesh** link from the product would save a second search. |
| Receive stock | The selected warehouse, batch, expiry, and received and verified units are recorded. Planned stock and stock on hold are tracked separately. Live eligibility requires a confirmed dispatch location. | The Inventory table starts with planned quantity and expiry. The most useful figures for daily work are **Ready to sell**, **Held for orders**, and **On hold**. |
| Add to bag | Bag updates check the current country price and stock. The bag itself does not hold units. | The stock page never states when a hold begins. |
| Choose delivery and place an order | Checkout checks the bag against a complete eligible warehouse, courier, and service area, then reserves units transactionally. Stock movement history records the hold. | The order can be opened separately. Inventory does not explain warehouse-level limits at the point staff see the total. |
| Pack and hand to courier | The picking list shows allocated batches and quantities. Recording handover deducts the reserved units once and starts shipment tracking. Pending eligible cash-on-delivery test orders can be packed. | The order view combines several tasks under **Fulfilment**. Packing and ready-to-send share the same operational state. |
| Cancel or expire an unpaid order | The applicable pre-dispatch order workflow releases the reservation. Movement history records why the units became available. | A plain **Stock released** timeline entry would make the effect easier to see. |
| Record delivery | Carrier events update the customer tracking page. Delivery does not deduct a second time. Cash collection requires a separate finance record. | **Shipments & tracking** is a second view of the order data with carrier-focused filters. |
| Receive a return | Staff receive and inspect the return. Held units can return to stock only through an eligible batch and verification, or be marked damaged. Refund approval and payment settlement are separate. | **Stock disposition** and **Quarantine** hide the practical options behind technical terms. |

Stock evidence comes from the isolated product and admin APIs, persisted movement history, the existing checkout and reservation tests, and the rendered Inventory and Orders workspaces. [Country availability calculation](../../backend/src/commerce/market.service.ts#L94) · [Reservation and stock movement](../../backend/src/commerce/market.service.ts#L360) · [Checkout stock reservation](../../backend/src/commerce/checkout.controller.ts#L206)

## Every admin page

**Global** means Global administration. **Country** means United Kingdom or Bangladesh. A connection can be working internally while the external service, provider, or production authorisation is still pending.

| Page | Connected to | Main usability issue or dependency |
| --- | --- | --- |
| Dashboard | All markets and Country read orders, local stock, queues, and setup checks. Global reads sales and operating metrics. Queue links carry the country and filter. | Three dashboard layouts with different meanings. Start with **Orders to pack**, **Stock to check**, **Payments to check**, and **Customer requests**. |
| Analytics | Global GBP sales, customer trends, orders, and workload. Country sales and order status in local currency. | **Verified sales**, **net merchandise**, and **settlement** need short definitions. Country payouts are unavailable without a provider. |
| Launch readiness | Prices, stock, warehouse, delivery, payment, tax, business, policy, email and staff checks. | Replace abstract status words with one next action and **Who needs to do it?** Group by **Set up products**, **Set up delivery**, and **Set up payments**. |
| Orders | Global and Country order lists, customer records subject to access, packing, tracking, cancellation, return requests, and payment status. | Shorten the default view to **New**, **To pack**, **To send**, **Sent**, and **Problems**. Put extra filters behind one button. |
| Payments | Country payment records, cash collection and discrepancies, recorded amounts, and original order references. Protected by identity verification. | Rename to **Payments received**. Link directly from Orders. Cash confirmation is test-only in the current flow. |
| Returns & refunds | Customer and staff requests, order items, receipt and inspection, inventory holds, refund approval, and settlement records. | Put the next action above the timeline. Show **Return arrived**, **Check returned items**, and **Refund sent** as distinct states. Live provider settlement remains unavailable. |
| Products | Global shared product listing, add/edit, upload/link images, archive and base values. Country descriptions, images and visibility drafts, owner publication. | Label **Shared product details** and **What customers see in this country**. Link to price and stock from the same row. |
| Market pricing | Country price and currency, used by storefront products and checkout. | Rename to **UK prices** or **Bangladesh prices**. Mark missing prices on the product row with a direct edit action. |
| Inventory | Global older stock adjustments, location transfers, export and movement history. Country batch receipts, adjustments, reservations and return verification. | Country stock is the daily source for managed checkout. Show warehouse and batch drill-down, readable phone rows, explicit stock labels and paginated history. |
| Warehouses | Country stock receipt, dispatch, return intake and delivery service locations. Address confirmation requires the owner. | Explain **Can send orders** and **Can receive returns**. Show which delivery services and stock depend on each warehouse. |
| Courier management | Country courier records used by delivery services, tracking, and eligible cash collection. | Rename to **Couriers**. Show **Used by these services** and explain manual tracking. Carrier automation requires a provider. |
| Shipping | Country services, postcode coverage, charges, couriers, warehouses, and UK free delivery. Global older store delivery settings are separate. | Rename to **Delivery rates**. Show the selected country, what is effective at country checkout, and sample eligible areas. Approval and activation remain outstanding. |
| Shipments & tracking | Dispatch state and recorded carrier events feed the order history and customer tracking view. | Rename to **Track deliveries**. Lead with late, failed, or returned parcels. Single-shipment workflow is implemented. |
| Customers | Global customer accounts. Country masked customer references and local order counts. | Country view resembles a list of references. Explain what staff can see and add a scoped **View orders** action. |
| Contact enquiries | Customer messages, status, and existing country order-reference matching. | Rename to **Customer inbox**. Make unread and resolved views obvious. Country assignment and reply tracking remain limited. |
| Live chat | Shared customer conversations, staff replies and presence. | Explain who can reply and where. Country permissions and order linking are separate from this shared inbox. |
| Customer media | Customer submissions, protected preview, publication approval and storefront display. | Show **Check permission**, **Preview photo/video**, and **Publish** as steps. Empty means submissions or approval are pending. |
| Reviews | Customer text, product association, moderation and storefront display. | Rename the approval button to **Show on the website** where appropriate. Explain where the approved review will appear. |
| Before & After | Paired images, permission and evidence review, storefront gallery. | Make **Check customer permission** and **Check supporting evidence** visible. Only approved genuine results qualify for display. |
| Promotions | Global shared campaigns. Country discount drafts and owner approval, then checkout date, country, and minimum-spend checks. | Rename to **Discounts & offers**. Show **Works at UK checkout** or **Works at Bangladesh checkout** with validity and blockers. |
| Newsletter | Subscriber consent, unsubscribe and permitted export. | Rename to **Email subscribers**. Show whether email sending is actually connected. |
| Announcements | Scheduled shared copy can feed the storefront header. | Rename to **Website banner**. Show where it appears and the exact active date range. |
| Editorial content | Private drafts, images, review, publishing and revision history for supported storefront sections. | Rename to **Website pages & photos**. Show the affected live page with the draft and published versions clearly differentiated. |
| Business information | Shared business identity, support fields and policy drafts. | Explain which fields customers will see and which are internal drafts. Confirm the owning business details before launch. |
| Market configuration | Country settings stored separately and used with market launch checks. | Rename to **Country setup**. Connect people directly to the missing price, delivery or payment step. |
| Payment methods | Shared and country payment setup. Country developer test card and cash options are gated. Provider contract exists. | Rename to **Payment setup**. Keep saved bank information, test availability, and a connected live provider visually distinct. |
| Taxes & currency | Global tax settings and country tax review drafts. GBP and BDT are handled separately. | Say **Tax setup**. Country draft values are awaiting approval and implementation. |
| Checkout settings | Shared guest checkout, discount, and checkout preferences with owner confirmation. | State which settings apply to both countries and link to the country-specific rate or payment screen where appropriate. |
| Notifications | Shared order email preferences, worker and order email status. | Rename to **Order emails**. Show **Sent**, **Waiting to send**, and **Email service needed**. Live delivery was outside this audit. |
| Policies | Returns settings, saved terms and policy review. | Rename to **Store policies**. Clearly distinguish **Draft** and **Shown to customers**. |
| Staff & permissions | Invitations, separate country assignments, effective-access preview, and session revocation after changes. | Call it **Team access**. Give role examples and show which changes still need the owner. |
| Security | Staff recovery, reset invitations, account suspension and session actions. | Rename to **Staff sign-in**. Explain who needs to sign in again after each action. |
| Audit logs | Recorded activity filterable by staff, country, action and date. | Rename to **Activity history**. Use human descriptions and link to related orders, products, or settings when permitted. |

The older **System settings** screen remains a compatibility view for saved sessions. The main navigation now points to its individual settings sections. The [screen registry](SHENERIO_ADMIN_SCREEN_REGISTRY.md) lists endpoints, permission requirements and supporting evidence.

## Shared components and wording

| Component | Audit finding | Preferred treatment |
| --- | --- | --- |
| Sidebar, market selector, breadcrumbs | Shared and country entries can use the same label. Opening another menu clears the current task view. | Keep the country visible in the page title and carry it through links to connected records. Use everyday drawer and button names. |
| Summary cards and charts | Dashboard cards work, but KPIs and charts can push records beyond the first phone screen. | Place the task count and primary action first. Put explanations next to the figures and chart details under **See report**. |
| Tables, search, filters, pagination | Global Products has search and filters, while country inventory relies on a wide list and separate disclosures. Several country record views have a fixed result limit. | Use an expandable record list on a phone. Keep search and status controls in the same location and show filtered versus total counts. |
| Forms, drawers and confirmations | Product, inventory, order, and team flows use drawers, full-page editors, and embedded form disclosures. The save pattern and field locations vary. | Use one primary action, field-level errors, a clear **Back** route and a confirmation that describes the actual effect. Keep identity verification for sensitive actions. |
| Loading, errors and empty states | Skeletons and empty states exist. A blank panel may mean no records, no matching filters, missing setup, or insufficient access. | State the reason and show one useful action. Keep loading and error messages separate from empty records. |
| Status badges and activity | Several screens show payment, delivery, and refund status side by side. Some timeline or filter labels come directly from stored state names. | Use one label per state and state the next step. Give a timestamp and a link where useful. |

| Current wording | Plain wording |
| --- | --- |
| Isolated review workspace | Test store |
| Work to review | Needs attention |
| Market configuration | Country setup |
| Global administration | Shared settings |
| Awaiting fulfilment | Waiting to pack or send |
| Confirm courier handover | Confirm parcel handed to courier |
| Delivery exceptions | Delivery problems |
| COD to reconcile | Confirm cash received |
| Collection discrepancy | Cash amount does not match |
| Reserved | Held for orders |
| Available | Ready to sell, with the location scope shown |
| Opening allocation | Planned first delivery |
| Quarantine | On hold for inspection |
| Stock disposition | What happens to returned stock? |
| Awaiting refund settlement | Refund approved, waiting to send |
| Apply publication decision | Publish changes or Hide from store |
| Verify access | Confirm your identity |

## Where to start

1. Make **Products and Stock** one guided path to country pricing, warehouses, stock history, and the affected orders. Resolve the duplicate stock labels before changing the dashboard's styling.
2. Make **Orders and Deliveries** show the next action, connect them to Payments and Returns, and shorten the order list on phones.
3. Simplify shared forms, filters, status badges, and empty states. Apply the same patterns to Customer inbox, Team access, and shared content.

## Verification boundary

The audit visited all 33 named admin pages across 153 desktop, tablet, and phone admin views, plus customer tracking. Desktop and phone covered the owner and both countries. The 768px pass covered the United Kingdom. The role-specific checks cited in the existing acceptance report exercised all eight staff roles. I used live browser navigation, read-only API comparisons, source tracing and those earlier isolated staff, stock, checkout, and return tests.

I opened the add/edit product forms, shared stock adjustment, country receipt, batch adjustment, movement history, local price and listing editors, new warehouse form, order drawer, and protected country enquiry. These were interface checks. The earlier integration tests supply the evidence for saved stock, order, refund, and permission changes.

The 390px Global Analytics automated accessibility scan flagged a violation in the broad run. A direct repeat after the page loaded reported zero violations, so the first result is unresolved. The measured pages had no document-wide horizontal overflow. Several tables require side-to-side scrolling. This audit covers navigation and the major controls and data connections. It does not independently execute every save, provider event, and moderation action.

Changes to live configuration, real payments or emails, and publication of customer records were outside the audit. Readiness evidence is from isolated fixtures. Live selling and full card or cash settlement were not verified.

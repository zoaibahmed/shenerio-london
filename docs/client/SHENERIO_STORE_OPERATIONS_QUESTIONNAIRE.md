# SHENERIO London store operations questionnaire

For Naim Hasan. Confirm the business decisions below with the SHENERIO team before enabling live checkout. Examples show the format of an answer. Supply your actual details through the agreed private channel and keep passwords, payment credentials and full banking details out of this document.

Decision statuses are **Confirmed**, **Awaiting Client**, **Requires Verification**, and **Not Applicable**. For an open item, record the answer and change the status once the decision has been verified. The examples are illustrative.

## A. Business and legal information

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| What legal name, address and business identifiers should appear on orders and policies? | Customers need to know who sells the goods. | Example: The trading name, registered entity, business address and registration number. | Before launch | System settings → Store information | SHENERIO London is the brand identity. The selling entity is unverified. | Awaiting Client · ______ |
| Who will approve the Terms and Privacy Policy before publication? | Stores must publish accurate terms and explain how customer data is handled. | Example: Our named adviser reviews the final drafts. | Before launch | System settings → Store information | Drafts can be stored privately. | Awaiting Client · ______ |

## B. Product details and prices

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Please provide the approved pack sizes, sellable SKUs, ingredient lists and product labels for launch. | Ensures listings and stock records match what is shipped. | Example: A manufacturer-approved pack sheet for each sellable SKU. | Before launch | Products | LUMICLEAR Target Serum £26 and LUMICLEAR Radiance Cream £36 are the documented prices. Final packaging and ingredients need verification. | Requires Verification · ______ |
| Should trial sizes or sets be sold at launch? | Each separately stocked item needs its own SKU, price and confirmed stock. | Example: Launch with the two existing products only. | Optional | Products | Two launch products are documented. | Awaiting Client · ______ |

## C. Countries and currencies

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Which countries should accept orders on launch day? Specify any areas you cannot serve. | Prevents checkout accepting an address the business cannot deliver to. | Example: UK only at launch, with named postcode exclusions. | Before live checkout | Shipping → Enabled delivery destinations | United Kingdom and Bangladesh are the confirmed selector options. Display in the selector does not establish delivery eligibility. | Awaiting Client · ______ |
| Should shoppers pay in GBP in every enabled market? | Payment, refunds and accounting need one agreed currency policy. | Example: Use GBP for all launch orders and omit local conversion. | Before live checkout | System settings → Taxes & pricing | The site currently prices in GBP. No exchange rate or BDT charging is configured. | Requires Verification · ______ |

## D. Payment methods and merchant accounts

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Which payment methods are approved for each launch country and who owns the merchant account? | Determines the integration and how payments are verified. | Example: Hosted card payment for UK orders, managed by the named finance owner. | Before live checkout | System settings → Payment methods | Sandbox card and COD exist. No live provider is connected. | Awaiting Client · ______ |
| If you want Cash on Delivery, where is it available, what does it cost, and how will your team verify courier collections? | Sets eligibility and prevents unverified orders appearing as paid. | Example: Named regions, an agreed minimum order and a courier reconciliation statement. | Before activating COD | System settings → Payment methods | COD limits and fee can be tested in the sandbox. Live collection is inactive. | Awaiting Client · ______ |
| If you want bank transfers, what instructions and reconciliation process are approved? | A transfer must be matched to the correct order before fulfilment. | Example: Customers quote their order number and finance confirms the cleared amount. | Optional | System settings → Payment methods | Private instructions can be drafted. Bank transfer checkout is inactive. | Awaiting Client · ______ |

## E. Shipping, delivery and couriers

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| What should each delivery service cost and what delivery estimates can the courier meet? | Checkout needs an agreed price and reliable published estimate. | Example: An approved rate sheet by destination and service. | Before live checkout | Shipping → Delivery services | No standard UK or Bangladesh charge is assumed. | Awaiting Client · ______ |
| How should free UK delivery over £50 work with discounts, special regions or extra fees? | A clear rule avoids a different total at checkout than the offer promises. | Example: Eligible UK standard orders with a merchandise subtotal strictly above £50. Confirm what discounts and fees do to eligibility. | Before enabling the free-delivery offer | Shipping → Delivery services | Free UK delivery over £50 is the stated requirement. Exclusions and the calculation basis need confirmation. | Requires Verification · ______ |
| Which courier and service will each region use, and how can customers track deliveries? | Staff need a courier and tracking procedure before dispatch. | Example: A named courier, standard service and its public tracking link format. | Before dispatching orders | Shipping → Courier profiles | Manual references are supported. Courier APIs are unconnected. | Awaiting Client · ______ |

## F. Warehouses and inventory

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Where will orders be dispatched from and how many units are sellable per SKU? | Controls what can be bought and where staff dispatch orders. | Example: One dispatch location with a confirmed opening stock count from a dated stocktake. | Before live checkout | Inventory and System settings → Inventory & dispatch | No stock quantity or dispatch location should be inferred. | Awaiting Client · ______ |
| What batch records, expiry checks and stock alert levels should the team use? | Helps staff avoid selling expired, damaged or quarantined skincare. | Example: Record the supplier lot on receipt and check the manufacturer date before adding units. | Before launch | Inventory → Adjust stock and Inventory & dispatch | The platform records adjustment metadata and a store-wide low-stock threshold. | Awaiting Client · ______ |

## G. Checkout and customer addresses

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Is account checkout acceptable at launch, and should the courier require a phone number? | Determines the checkout path and the data collected. | Example: Account checkout with a contact telephone needed for deliveries. | Before live checkout | System settings → Checkout | Account checkout is enabled by default. Guest checkout can be enabled for sandbox testing. | Awaiting Client · ______ |
| Should customers provide a separate billing address or order note, and what acknowledgement is required? | Collects only necessary information and presents approved terms at the correct point. | Example: Optional billing address and a reviewed checkout acknowledgement. | Before launch | System settings → Checkout | Billing and notes are configurable. Terms acknowledgement uses the published revision after approval. | Awaiting Client · ______ |

## H. Order processing and fulfilment

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Who prepares, dispatches and confirms delivery, and what counts as delivery evidence? | Gives each person a clear action and keeps order status accurate. | Example: Operations records the tracking number and verifies delivery against the courier record. | Before live checkout | Orders and Staff & permissions | Dispatch and delivery can be recorded manually. | Awaiting Client · ______ |

## I. Returns, refunds and cancellations

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| What reviewed policy applies to cancellations and returns in each market? Provide the contact route and return address. | Customers need a clear process that preserves applicable statutory rights. | Example: A reviewed policy covering ordinary returns and separate instructions for defective goods. | Before launch | System settings → Returns policy | The policy stays private until an owner records legal review and publishes it. | Requires Verification · ______ |
| Who inspects returns, authorises a refund and verifies settlement? | Prevents unsafe restocking and recording refunds before money has moved. | Example: Warehouse checks the goods and the owner confirms the amount against the approved policy. | Before live checkout | Returns & refunds and Staff & permissions | Sandbox settlement and supervised inspection are available. Live refunds require the provider workflow. | Awaiting Client · ______ |

## J. Tax and duties

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Has your adviser confirmed VAT registration, product and delivery tax treatment, and receipt details? | Checkout and invoices must present the agreed amounts. | Example: An adviser supplies VAT status, the approved rate and how it appears on a receipt. | Before live checkout | System settings → Taxes & pricing | Live tax calculation is inactive. | Requires Verification · ______ |
| If Bangladesh is enabled, who imports the goods and who pays any duties or charges? | Shoppers need to understand the real cost before ordering. | Example: The appointed importer confirms the treatment and the customer-facing notice. | Before enabling Bangladesh | System settings → Taxes & pricing and Shipping | Bangladesh appears in the selector. Import terms are unverified. | Requires Verification · ______ |

## K. Order notifications and support

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Which email address will send customer order updates, and who handles replies? | Customers need a working channel for confirmation and order support. | Example: An approved store mailbox and a nominated support owner. | Before live checkout | System settings → Notifications and Store information | Order email choices can be saved. Sending requires an approved sender and explicit activation. | Awaiting Client · ______ |
| Which events should generate messages and what support hours can you publish? | Confirms what customers should expect after purchase or when asking for help. | Example: Confirmation and dispatch emails, with contact hours supplied by the team. | Before launch | System settings → Notifications | Events can be selected. No staffed hours are assumed. | Awaiting Client · ______ |

## L. Staff and permissions

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Who owns the administration account and what work should each staff member be allowed to do? | Limits access to payments, customer data and sensitive settings. | Example: One owner, an order manager and a customer support team member. | Before launch | Staff & permissions | Roles and session revocation already exist. Owner confirmation protects staff changes. | Awaiting Client · ______ |

## M. Promotions and discount policies

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Are any launch offers approved? Provide dates, eligible orders and sale terms. | Avoids displaying promotional terms the business cannot honour. | Example: No launch discount until approved by the owner. | Optional unless published | Promotions and System settings → Checkout | Discount codes can be disabled. Offers require approval. | Awaiting Client · ______ |

## N. Final launch approvals

| Question | Why it matters | Example answer | Required | Admin setting | What we know | Answer and status |
|---|---|---|---|---|---|---|
| Who will approve the public policies, sample checkout, dispatch, support and final handover? | Records who has signed off the operating workflow and launch. | Example: The business owner approves the live rehearsal after legal and finance review. | Before launch | System settings and Audit logs | The sandbox is for rehearsal. Public activation is a separate decision. | Awaiting Client · ______ |

## References for the review

Check the applicable rules with your advisers before publishing. [GOV.UK online and distance selling](https://www.gov.uk/online-and-distance-selling-for-businesses), [GOV.UK returns and refunds guidance](https://www.gov.uk/accepting-returns-and-giving-refunds), [HMRC VAT registration guidance](https://www.gov.uk/government/publications/vat-notice-7001-should-i-be-registered-for-vat/vat-notice-7001-should-i-be-registered-for-vat), and [Bangladesh National Board of Revenue customs legislation](https://nbr.gov.bd/uploads/acts/Customs_Act_23_English.pdf).

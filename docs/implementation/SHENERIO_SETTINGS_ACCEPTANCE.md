# SHENERIO London · Settings acceptance

**Review date** 13–14 December 2026  
**Scope** Existing Admin Settings, the Contact page’s approved contact details and the existing manual shipment booking form.  
**Live payment readiness** Blocked. Stripe showed no verified merchant connection and no verified live payment notifications. UK bank transfer, Bangladesh payments and Bangladesh cash collection are closed to real customers.

## Browser evidence

The screenshots are from the running application with isolated QA records. Sample couriers, addresses, policy text and banking numbers were used only in that environment. Password and banking inputs are masked in captures. The client-review database is separate.

| Screen | Evidence |
| --- | --- |
| Navigation and Business Details | [Before](admin-acceptance/settings/before-business-details.png) · [Grouped Settings](admin-acceptance/settings/overview-1440.png) · [Saved details](admin-acceptance/settings/business-1440.png) · [Edit on phone](admin-acceptance/settings/business-edit-390.png) |
| Stripe | [Default state](admin-acceptance/settings/stripe-1440.png) · [Test setup and unavailable secure storage](admin-acceptance/settings/stripe-advanced-1440.png) |
| Bank transfer and COD | [UK bank transfer](admin-acceptance/settings/bank-1440.png) · [Bangladesh cash on delivery](admin-acceptance/settings/cod-1440.png) |
| Courier and shipping | [Add courier](admin-acceptance/settings/courier-add-1440.png) · [Edit courier](admin-acceptance/settings/courier-edit-1440.png) · [Delivery service](admin-acceptance/settings/delivery-edit-1440.png) |
| Warehouse | [Desktop](admin-acceptance/settings/warehouses-1440.png) · [Address drawer](admin-acceptance/settings/warehouse-edit-1440.png) |
| Tax | [Approval and checkout status](admin-acceptance/settings/tax-1440.png) · [Draft editor](admin-acceptance/settings/tax-edit-1440.png) |
| Policies | [Before](admin-acceptance/settings/before-store-policies.png) · [Policy draft](admin-acceptance/settings/policy-draft-1440.png) · [Published version and history](admin-acceptance/settings/returns-policy-1440.png) |
| Checkout preferences | [Before](admin-acceptance/settings/before-checkout-settings.png) · [Edit form](admin-acceptance/settings/checkout-edit-1440.png) |
| Order emails | [Before](admin-acceptance/settings/before-order-emails.png) · [Sender and verification status](admin-acceptance/settings/email-1440.png) · [Sender editor](admin-acceptance/settings/email-edit-1440.png) |
| Team and security | [Invite](admin-acceptance/settings/team-invite-1440.png) · [Country roles](admin-acceptance/settings/roles-edit-1440.png) · [Security](admin-acceptance/settings/security-edit-1440.png) |

## What persists and what takes effect

| Setting | Operation and evidence |
| --- | --- |
| Company and support | The confirmed legal name, trading name, registration number and country come from the existing business record. The HTTPS website and registered office can be edited independently. The support contact has its own approval toggle. Only approved support email and phone are returned by the public Contact endpoint. |
| Country and checkout | Each country retains its local currency and readiness. Shared checkout preferences use the existing checkout service. The managed UK and Bangladesh checkout requires a contact phone. An owner can edit guest and account checkout, billing, notes, discounts and terms. |
| Stripe | Separate test and live entry, format validation, encrypted write-only storage and masked saved status. The connection check calls Stripe’s current-account endpoint. Only a recorded account check counts as connected. Live readiness shows deployment approval, merchant, signed updates, rehearsal, public URLs and UK store requirements. Hosted Checkout keeps card-entry fields on Stripe. [Stripe merchant verification](https://docs.stripe.com/get-started/account/set-up) · [API keys](https://docs.stripe.com/keys) · [Payment notifications](https://docs.stripe.com/webhooks) |
| Bank transfer | A private UK GBP bank instruction draft, masked account suffix and hidden sort code. A new or changed account requires both valid UK fields. The draft stays out of the customer checkout. The existing isolated bank transfer remains separate and uses authorised confirmation of cleared test funds. |
| Courier, service and warehouse | Courier company information, optional contacts and an official tracking link with the `{tracking}` placeholder persist by market. Delivery services connect the courier and a selected pickup warehouse. Inactive records can be saved for review. Enabling new services requires an eligible pickup location and approved courier. Weight limits affect eligibility when configured. Parcel dimension notes guide staff. Pickup scheduling and label references are recorded in the existing booking record. |
| Courier APIs | Manual booking and staff-recorded tracking are available. No courier connector is implemented. A courier website and tracking link provide links only. |
| Tax | A private draft and adviser-approved version are stored separately. New draft changes leave the approved snapshot intact. Only the approved tax-inclusive UK treatment can affect enabled UK live checkout. Bangladesh tax treatment can be recorded as a draft and requires adviser confirmation and live checkout integration. |
| Policies | Returns, Terms and Privacy have separate private editors, previews, a reviewed publication action and published history. Editing a draft does not replace the current public text. Publication is owner-only and records the draft version and legal review reference. |
| Email and notifications | Display name, approved sender address and reply-to are managed independently from the selected events. The sending service must match the selected sender and the deployment must confirm domain verification. Mail-server acceptance has a timestamp if observed. Returns send an optional update when a return is requested or reaches a customer-relevant stage. |
| Team and diagnostics | Staff directory, role editor and security views open the existing audited team workflows. Diagnostics check the current database connection and require the owner or the assigned technical capability in that country. |

Small drafts and notification choices use the owner’s authenticated session. Sensitive settings and publication require current verification. The existing server-side five-minute window can cover multiple authorised changes. Staff privileges and high-risk payment actions retain their protections. No application password or development email is assigned to these fields.

## Verification

- Chromium covered 23 Settings destinations at 1440, 1280, 1024, 768, 390 and 375 pixels. The final 375-pixel activity check passed with its own QA owner session after the first run reached the normal verification limit. Drawers fit the tested viewports. The Settings overview, sender form and courier form returned zero Axe WCAG A/AA violations in their checked scopes.
- Actual API and MongoDB checks verified saved business and support information, rejected invalid website and support addresses, stale revisions, sender and notification choices, checkout changes in both markets, legal publication history, a masked bank draft, manual courier and delivery records, tax draft separation, and settings persistence after logout and sign-in.
- Invalid courier tracking, unsupported courier credentials, incomplete warehouse addresses, wrong-market diagnostics and unauthorised settings requests were rejected. Test credentials remained unavailable when the encryption key was missing.
- Example website and email hints in the UI are placeholders only. Test examples were saved only in the isolated database. The ordinary review database contains no test banking or merchant credentials.

## Files changed in this Settings pass

- Admin navigation and shared controls `app/src/pages/Admin.tsx`, `app/src/pages/AdminSettings.tsx`, `app/src/pages/AdminSettings.css`, `app/src/lib/settingsNavigation.ts`, `app/src/lib/recentVerification.ts`, `app/src/components/admin/SensitiveAccess.tsx`, `app/src/components/admin/OwnerConfirmationFields.tsx`. Removed the superseded `app/src/pages/AdminStoreOperations.tsx` screen.
- Setup and business screens `app/src/pages/AdminBankTransfer.tsx`, `app/src/pages/AdminStripeSettings.tsx`, `app/src/pages/AdminMarkets.tsx`, `app/src/pages/AdminMarketDelivery.tsx`, `app/src/pages/StaffPanel.tsx`, `app/src/pages/MarketOrderWorkspace.tsx` and `app/src/pages/Contact.tsx`.
- Backend `backend/src/auth/owner-confirmation.service.ts`, `backend/src/commerce/store-settings.ts`, `backend/src/commerce/store-settings.service.ts`, `backend/src/commerce/store-settings.controller.ts`, `backend/src/commerce/store-policy.controller.ts`, `backend/src/commerce/order-notifications.service.ts`, `backend/src/commerce/returns.controller.ts`, `backend/src/commerce/market.controller.ts`, `backend/src/commerce/market.service.ts`, `backend/src/commerce/market-delivery.ts`, `backend/src/commerce/checkout-policy.service.ts`, `backend/src/commerce/stripe-settings.controller.ts`, `backend/src/commerce/stripe-settings.service.ts`, `backend/src/commerce/finance.controller.ts`, `backend/src/commerce/finance.service.ts` and `backend/src/commerce/order-management.service.ts`. `backend/.env.example` documents the mail domain verification flag.
- Tests `app/scripts/settings-acceptance-qa.mjs`, `app/scripts/final-admin-browser-qa.mjs`, `app/scripts/final-autofill-browser-qa.mjs` and `backend/test/settings-stripe-connection.cjs`.

## Client and provider dependencies

- **Client Admin access** requires the real owner account and approval of the review verification sender.
- **UK Stripe** requires the approved merchant account, actual public storefront, production secure storage, public HTTPS payment endpoint, a signed merchant event, the approved payment and refund rehearsal, UK delivery and other store launch checks, and owner activation.
- **UK bank transfer** requires approved account instructions and a verified live funds process before publication or activation. **Bangladesh** still needs its approved online payment provider and COD collection agreement.
- **Courier delivery** requires verified pickup and return arrangements, agreed services, rates and regions. Manual booking works once the owner configures the relevant particulars. Automatic booking requires an approved, implemented courier integration.
- **Customer communication and legal** need the actual registered office, approved support contacts, verified production sender, mail delivery rehearsal and legally reviewed policy wording. The existing storefront remains available for private review.

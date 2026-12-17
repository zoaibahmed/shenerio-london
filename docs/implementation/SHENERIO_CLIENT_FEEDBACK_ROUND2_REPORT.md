# SHENERIO — client feedback round 2

Implemented on `codex/client-feedback-round-2`. No push, deployment, live payment activation or production shipping changes were made. Earlier uncommitted work is retained. A source checkpoint was saved privately before this pass.

## Review

- Main website: http://localhost:3000/
- Our Story: http://localhost:3000/#/our-story
- Our Future: http://localhost:3000/#/our-future
- Founder’s letter: http://localhost:3000/#/founders-letter
- Skincare Stories: http://localhost:3000/#/skincare-stories
- Contributions and their status: http://localhost:3000/#/account/share
- Admin: http://localhost:3000/#/admin → Editorial content, Reviews, Customer media, Before & After.
- Backend: http://localhost:4000/api/v1/health — checked `ok`, database `connected`, isolatedTest `false`. This is the existing Atlas configuration/database, not the disposable test database.

## Client requirements compliance

| Requirement | Delivered | Status |
| --- | --- | --- |
| 1. Logo font | Existing wordmark preserved, with dedicated `.font-brand` styling in header/menu/footer. Cormorant Garamond remains editorial; Jost remains body typography, as instructed in the follow-up. | Implemented and tested; official logo verification requires client decision. |
| 2. Country selection | Exactly United Kingdom and Bangladesh; persistent preference, synchronized menu/footer/checkout. Matching saved address defaults. GBP retained. Existing admin shipping/payment configuration remains authoritative. | Implemented and tested. Bangladesh commercial eligibility/rates remain subject to merchant configuration. |
| 3. Key Ingredients | Large editorial feature, offset detail image and accessible numbered selectors on Home. Eight-image interactive Formulation atlas replaces its static three-image grid. Shared approved-image overrides also reach both PDP ingredient features. Source education, product mappings and four PDP sections retained. | Implemented and tested; final manufacturer/INCI and photo selection approval remain required. |
| 4. Newsletter popup | Rectangular photo/form layout, subtle corners, stacked mobile composition, existing frequency controls, consent, validation, real backend storage, Escape and focus handling retained. | Implemented and tested. |
| 5. Doctor’s Note concept | “A Note on Our Formulations” with three editorial images, two-product explanation and source-based philosophy, between Home ingredients and London/Korea. No invented doctor, endorsement or medical credentials. Backend prevents publishing a medically attributed title through this workflow. | Implemented, awaiting final editorial/image approval. Professional attribution is intentionally not activated. |
| 6. Homepage newsletter | Separate “Letters from the House” composition, overlapping editorial caption, existing subscription service. Before & After remains directly above it and retains genuine-content publication gates. | Implemented and tested. |
| 7. Skincare Stories | Dedicated page, homepage invitation/approved feed, personal stories with optional product/photo/film, authenticated private submissions, account status, review/moderation, immediate permission withdrawal and removal requests. No invented customer testimonials. | Implemented and tested; genuine customer content awaits supply and consent/evidence approval. |
| 8. PDF chapters | Three substantial separate pages, full first-person founder letter, navigation/footer links. Distinct story, milestone and letter compositions. 2030/2035 initiatives explicitly aspirational. No invented founder identity or portrait. | Implemented and tested; final narrative/publication sign-off remains required. |

## Source and brand decisions

The supplied **SHENERIO ABOUT US AND STORY.pdf**, eight physical pages, was extracted in reading order and visually inspected. Our Story spans physical pages 1–4, Our Future spans 4–6, and the founder letter spans 6–8. Paragraphs that cross physical page boundaries remain joined. Source text is stored in `app/src/data/brandChapters.json`; heading case and layout were adapted without replacing the narrative with summaries.

The five-year journey and almost-30-country feedback statements remain the client’s supplied narrative, pending final publication approval. The Care Initiative and Skin Cancer Research Centre are ambitions, not current services. The letter retains “The Founder” and first-person copy without inventing a name, handwritten signature or founder photograph.

The follow-up explicitly authorized preserving the current wordmark and keeping the existing Cormorant/Jost pairing. Official logo artwork/typeface verification is the only unresolved **branding asset** dependency.

Existing photographic assets were reused. Credits remain in `app/CREDITS.md`; illustrative skin, glass, texture and cultural images do not represent a named customer, founder, clinical result or owned laboratory. Final image selection and claims approval still belong to the client. No reference-brand media was copied into SHENERIO.

## Administration and backend integration

New editorial records cover the three chapters, formulation note, homepage newsletter, newsletter popup and ingredient imagery. Authorized owner/admin/store/content roles can edit source-based fields and image links or upload photographs, save private drafts, publish with review confirmation and an approval reference, unpublish and restore an earlier draft. Ingredient management exposes imagery rather than editable ingredient claims. Customer support and customer roles cannot edit editorial content.

Publication uses revision checks: a stale/concurrent save receives a conflict instead of overwriting another editor. Up to 20 prior snapshots are retained with audit events and actor/time. Restoring a revision does not publish automatically. Public responses exclude drafts, history and approval records. Unpublishing ingredient image overrides restores the original illustrative images; mandatory ingredient education remains available.

New endpoints, all under `/api/v1`:

- `GET /editorial/:key` — published content or explicit unpublish state.
- `GET /admin/editorial` and `/admin/editorial/:key` — authorized content administration.
- `PUT /admin/editorial/:key` — validated private draft with expected revision.
- `POST /admin/editorial/:key/publish`, `/unpublish`, `/restore/:revision`.
- `GET /submissions` — the signed-in customer’s own contributions.
- `POST /submissions/:kind/:id/withdraw` — owner-only unpublish/withdrawal and removal request.

Existing `/submissions`, `/customer-assets`, `/uploads`, `/content/*`, newsletter and moderation services are reused. Publication still requires consent, evidence and claims review. Withdrawn content cannot be republished through ordinary moderation; private evidence and ownership records are not returned publicly. Withdrawal unpublishes immediately and records a removal request; permanent erasure/retention processing is not falsely promised.

## Tests actually run

| Check | Result |
| --- | --- |
| Frontend TypeScript (`npm run typecheck`, also part of build) | Passed. |
| Frontend ESLint | Passed. |
| Frontend production build | Passed. Existing Tailwind ambiguous-utility warnings and the ~517 KB lazy admin chunk warning remain; no new dependency was installed. |
| Frontend content/unit tests | 38 passed. Includes personal-story publication without a product and real-video requirements. |
| Backend TypeScript/build and ESLint | Passed. |
| Existing backend suite | Passed: four pricing tests; registration/login/permissions/logout; product and stock transactions; contact/newsletter/unsubscribe/chat; moderation safeguards; addresses and password reset/session invalidation; cancellation restores stock once; concurrent checkout; private GridFS uploads. |
| New editorial/story API tests | Passed: role denial, draft privacy, reviewed publishing, stale/concurrent save conflicts, restore, audit, invalid URL rejection, blocked unsupported medical attribution, unpublish, owner-only contributions, moderation, permission withdrawal, blocked republication and invalid input. |
| Responsive route checks | 65 passed: 13 routes at 1440, 1024, 768, 390 and 375 px. No horizontal page overflow or detected broken loaded images. |
| New admin editor | Five widths passed; source text/paragraphs, image upload and MongoDB draft persistence, publication and moderation tested in the browser. |
| Newsletter | Actual isolated-backend subscription persisted with consent. Invalid email feedback and Escape dismissal verified. |
| Stories | Browser personal-story submission without a product → private review → authorized approval → public display → customer permission withdrawal → public removal passed. |
| Country/checkout | BD preference initializes checkout; saved GB address, checkout selector and footer stay synchronized; selection persists. GBP and shipping/payment configuration stay unchanged. Live card payment remains disabled; fallback delivery is explicitly sandbox. |
| Normal motion and ingredients | All eight desktop atlas selections, four mobile selections and both PDP ingredient selectors/next controls passed at 1440/390. Four PDP information sections remain present. |
| Accessibility | Four new public page scans, the admin editor and two atlas scans passed axe WCAG A/AA checks. Keyboard ingredient navigation, focus, consent controls, Escape and reduced-motion experience tested. Newsletter popup scans also passed at 1440/390 with no violations. |
| Existing browser shopping/authentication | Passed: guest bag → registration OTP and refresh → account/addresses → sandbox checkout/order history → logout. Administrator password login without OTP, 17 existing management views, role redirects, five-width sidebar checks and logout passed. |
| Previous chat/runtime fix | Support regression script passed mount/send/poll/close/reopen, mobile, interrupted requests, cleanup and route-appropriate preload checks. |
| Existing cursor regression | Passed: circular hover/press/precision, native text/drag/selection controls, keyboard, touch/preferences and route cleanup. |
| Browser errors | Final round-two and country/motion suites reported no unexpected console/runtime errors. |

Tests that create accounts, publish synthetic records, send test mail, upload files or place sandbox orders used a separate disposable local MongoDB replica set/API on port 4001. They did **not** mutate Atlas merchant records, send real test emails or enable live payments. Synthetic records were labelled, then cleaned up. The review application remains connected to the original Atlas database on port 4000.

Directional rendering observation: 120 requestAnimationFrame samples during a homepage ingredient change measured median 16.7 ms and p95 16.8 ms, with no sample over 33 ms and no observed long tasks in that window. Wheel scrolling responded and no runtime errors occurred. This headless Chromium workstation sample is not a physical-device, slow-network or production-performance guarantee. No new scroll controller, continuous blur, scroll hijacking or long pinning was introduced.

## Screenshot evidence

Genuine browser captures; no generated page mockups or fabricated customer results.

| Area | Desktop | Mobile |
| --- | --- | --- |
| Home ingredients, before | [Baseline](client-round2/ingredient-before.png) | — |
| Home ingredients, after | [Desktop](client-round2/ingredient-after-desktop.png) | [Mobile](client-round2/ingredient-after-mobile.png) |
| Formulation atlas | [Desktop](client-round2/atlas-1440.png) | [Mobile](client-round2/atlas-390.png) |
| Newsletter popup | [Desktop](client-round2/newsletter-popup-desktop.png) | [Mobile](client-round2/newsletter-popup-mobile.png) |
| Homepage newsletter | [Desktop](client-round2/newsletter-home-desktop.png) | [Mobile](client-round2/newsletter-home-mobile.png) |
| Formulation note | [Desktop](client-round2/formulation-note-desktop.png) | [Mobile](client-round2/formulation-note-mobile.png) |
| UK/Bangladesh selector | [Desktop](client-round2/country-desktop.png) | [Mobile](client-round2/country-mobile.png) |
| Our Story | [Desktop](client-round2/our-story-desktop.png) | [Mobile](client-round2/our-story-mobile.png) |
| Our Future | [Desktop](client-round2/our-future-desktop.png) | [Mobile](client-round2/our-future-mobile.png) |
| Founder letter | [Desktop](client-round2/founders-letter-desktop.png) | [Mobile](client-round2/founders-letter-mobile.png) |
| Skincare Stories | [Desktop](client-round2/skincare-stories-desktop.png) | [Mobile](client-round2/skincare-stories-mobile.png) |
| Admin editing | [Desktop](client-round2/admin-editorial-desktop.png) | Tested at five widths |
| Moderation | [Desktop](client-round2/admin-moderation-desktop.png) | Existing responsive moderation retained |

The baseline capture is from the previous built homepage before this pass. It includes a local-preview API/CORS error toast unrelated to its ingredient layout; the current main-origin suites pass without that error. Section captures include their genuine responsive composition and may include a fixed header or Customer Care launcher.

Machine-readable evidence: `client-round2/browser-results.json`, `country-motion-results.json`, and `performance-observations.json`.

## Remaining decisions and limits

- **Requires client decision:** official logo asset/font verification; current appearance is preserved exactly.
- **Implemented, awaiting content approval:** final brand narrative, five-year/almost-30-country statements, formulation/photo selection and source/manufacturer/INCI reconciliation. Existing public product-claim gates remain in place.
- **Implemented, awaiting genuine content:** customer photographs, films, testimonials and four/five verified before-and-after pairs with permission/evidence. Empty/invitation states are intentional; private layout previews remain clearly identified.
- **Awaiting merchant configuration:** approved Bangladesh shipping/returns/tax/payment terms and any currency decision. Selecting BD does not create a rate, enable COD or activate live payments. Existing sandbox delivery remains explicitly labelled.
- **Intentionally inactive:** doctor/medical endorsement without professional authorization, live card payments and unapproved promotions. No fictional credentials or clinical results were added.
- **Testing limits:** no physical iOS/Android device lab, full assistive-technology audit, live payment test, real customer publication, or production email campaign was performed. Automated accessibility checks supplement rather than replace those reviews.
- No public deployment or repository push was performed.

## Exact implementation files changed in this pass

Compared with the pre-pass source checkpoint, not with the older repository commit (which also contains earlier pending work):

- `app/src/App.tsx`
- `app/src/components/Footer.tsx`
- `app/src/components/FormulationAtlas.tsx`
- `app/src/components/Header.tsx`
- `app/src/components/HomeCustomerExperiences.tsx`
- `app/src/components/HomeFormulation.tsx`
- `app/src/components/Popups.tsx`
- `app/src/components/ProductIngredients.tsx`
- `app/src/data/homepage.ts`
- `app/src/lib/adminAccess.ts`
- `app/src/lib/checkout.ts`
- `app/src/pages/Admin.tsx`
- `app/src/pages/Checkout.tsx`
- `app/src/pages/Formulation.tsx`
- `app/src/pages/Home.tsx`
- `app/src/pages/ManagementPanel.tsx`
- `app/src/pages/ShareExperience.tsx`
- `app/src/pages/StaffPanel.tsx`
- `backend/src/commerce/commerce.module.ts`
- `backend/src/commerce/management.controller.ts`
- `app/scripts/client-round2-country-qa.mjs`
- `app/scripts/client-round2-qa.mjs`
- `app/scripts/client-round2.test.mjs`
- `app/src/components/CountrySelector.tsx`
- `app/src/components/FormulationNote.tsx`
- `app/src/components/HouseNewsletter.tsx`
- `app/src/components/SkincareInvitation.tsx`
- `app/src/components/admin/AdminRecordEditor.tsx`
- `app/src/data/brandChapters.json`
- `app/src/data/editorialDefaults.ts`
- `app/src/lib/countries.ts`
- `app/src/lib/editorialContent.ts`
- `app/src/lib/useIngredientImages.ts`
- `app/src/pages/BrandChapter.tsx`
- `app/src/pages/EditorialAdmin.css`
- `app/src/pages/EditorialAdmin.tsx`
- `app/src/pages/RoundTwo.css`
- `app/src/pages/SkincareStories.tsx`
- `backend/src/commerce/editorial.controller.ts`
- `backend/test/client-round2.cjs`

Also added this report and the evidence files under `docs/implementation/client-round2/`. Temporary source extraction, test logs and the private checkpoint remain under ignored `tmp/client-round2/`. Existing cursor, account, support and prior administration changes were preserved.

## Local running applications

The review site is running on port 3000 and the original Atlas-backed API on port 4000. To restart, use Node 24 for the backend, then run `npm run build` and `npm start` from `D:\new-client\backend`. Run `npm run dev -- --host localhost` from `D:\new-client\app` in a second terminal. Existing ignored environment files are preserved; no credentials belong in this report. New mutation tests require the disposable local replica set and isolated API on port 4001; their safety checks refuse Atlas.

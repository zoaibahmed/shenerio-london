# SHENERIO London storefront refinement

Review the main storefront at [localhost:3000](http://localhost:3000/). The work covers the newsletter invitation, ingredient education, Skincare Stories and the formulation note. Checkout work is deferred.

## What changed

| Experience | Implementation |
| --- | --- |
| Newsletter | A wide ivory invitation with copy on the left and the LUMICLEAR serum photograph on the right. The mobile image stacks above the form. The form validates email and consent, reports the subscription service result and offers the existing unsubscribe action. An automatic invitation waits for an engaged homepage visit. The dialog remembers dismissal for 14 days on the same browser. |
| Key Ingredients | A shared editorial layout for Home, Formulation and the Key Ingredients accordions on both product pages. Each selection pairs an existing illustrative photograph with a short explanation. Keyboard arrows move between tabs and Enter or Space activates the selection. The stage has stable dimensions and respects reduced motion. Product pages present general education until manufacturer approval allows product-specific pairings. |
| Skincare Stories | A homepage invitation, a public editorial page and a contribution form for signed-in customers. The existing service stores writing, photographs and films privately with publication consent. The public page shows approved stories and offers format filters only when those formats exist. Staff can review material through existing moderation and customers can withdraw permission. |
| Formulation note | A brief editorial introduction to the two-step ritual with a diptych of the existing LUMICLEAR serum and cream photographs and a link to the formulation page. The title attributes the note to the House. The reference informed the educational format. [Dr. Barbara Sturm’s Doctor’s Notes](https://www.drsturm.com/doctors-notes/) |

## Rendered evidence

| View | Desktop | Mobile |
| --- | --- | --- |
| Newsletter invitation | [Before](client-experience/newsletter-before-1440.png) · [After](client-experience/newsletter-after-1440.png) | [Before](client-experience/newsletter-before-390.png) · [After](client-experience/newsletter-after-390.png) |
| Homepage ingredients | [Before](client-experience/ingredients-home-before-1440.png) · [After](client-experience/ingredients-home-after-1440.png) | [Before](client-experience/ingredients-home-before-390.png) · [After](client-experience/ingredients-home-after-390.png) |
| Formulation ingredients | [Before](client-experience/ingredients-formulation-before-1440.png) · [After](client-experience/ingredients-formulation-after-1440.png) | [Before](client-experience/ingredients-formulation-before-390.png) · [After](client-experience/ingredients-formulation-after-390.png) |
| Target Serum ingredients | [Before](client-experience/ingredients-serum-before-1440.png) · [After](client-experience/ingredients-serum-after-1440.png) | [Before](client-experience/ingredients-serum-before-390.png) · [After](client-experience/ingredients-serum-after-390.png) |
| Radiance Cream ingredients | [Before](client-experience/ingredients-cream-before-1440.png) · [After](client-experience/ingredients-cream-after-1440.png) | [Before](client-experience/ingredients-cream-before-390.png) · [After](client-experience/ingredients-cream-after-390.png) |
| Homepage Stories invitation | [Desktop](client-experience/stories-home-1440.png) | [Mobile](client-experience/stories-home-390.png) |
| Public Stories | [Desktop](client-experience/stories-public-1440.png) | [Mobile](client-experience/stories-public-390.png) |
| Customer contribution | [Desktop](client-experience/story-submission-1440.png) | [Mobile](client-experience/story-submission-390.png) |
| Formulation note | [Desktop](client-experience/formulation-note-1440.png) | [Mobile](client-experience/formulation-note-390.png) |

The admin views show clearly labelled synthetic records from an isolated test database. The fixture accounts, submissions and uploaded files were removed after the test. [Written-story review](client-experience/admin-moderation-review-1440.png) · [Private upload in moderation](client-experience/admin-moderation-media-1440.png)

## Functional validation

- Chromium completed 30 route and viewport checks at 1440, 1024, 768, 390 and 375 px. All 20 ingredient switch checks retained the same layout dimensions, and all five newsletter layouts fitted their viewport. The close button also remained reachable at 375×570 px with modal scrolling. Tablet and desktop keyboard interaction, mobile tap, and both motion preferences were exercised. [Responsive results](client-experience/responsive-results.json)
- Eleven scoped axe checks across the newsletter, ingredient layouts, public Stories and the contribution form found no violations. The final browser runs recorded no unexpected console or runtime errors. An earlier parallel sweep reached the existing API rate limit, so the responsive rerun was paced with the rate-limit policy in place.
- TypeScript, ESLint, production build and all 38 content tests passed. Vite continues to warn about the existing admin bundle exceeding 500 kB before compression.
- The browser submitted a real newsletter opt-in to the isolated store API and verified the MongoDB consent timestamp. It also tested invalid email, missing consent, an unavailable service, unsubscribe, keyboard focus and repeat dismissal. The unavailable-service case was deliberately injected. [Functional results](client-experience/functional-results.json)
- A signed-out customer signed in using the development OTP workflow and returned directly to the contribution form. The browser saved a written story and a second submission with a photograph and MP4 as private drafts. Anonymous requests for the draft assets were denied. The written story published through the admin UI, and the approved film played from the media service. The test then rejected the media and withdrew publication permission for the written story. Both left the public page. [Functional results](client-experience/functional-results.json)
- The before-and-after section still precedes the newsletter. Its public release depends on the existing approved-comparison requirements. The main navigation still offers the UK and Bangladesh. The muted homepage video played in private review. The three PDF-based brand pages were checked on their existing routes. The 2030 Care Initiative and the 2035 research centre remain future ambitions. The current wordmark stays in its dedicated brand placements.
- The shopping bag and checkout received page smoke checks only. Today’s work leaves checkout implementation to the later phase.

## Files changed

| Area | Files |
| --- | --- |
| Newsletter | `app/src/components/NewsletterSignup.tsx`, `app/src/components/Popups.tsx`, `app/src/components/StoreOverlayStyles.css` |
| Ingredients | `app/src/components/IngredientFeature.tsx`, `app/src/components/IngredientFeature.css`, `app/src/components/HomeFormulation.tsx`, `app/src/components/FormulationAtlas.tsx`, `app/src/components/ProductIngredients.tsx`, `app/src/data/formulation.ts`, `app/src/pages/Formulation.css` |
| Skincare Stories | `app/src/components/HomeCustomerExperiences.tsx`, `app/src/components/SkincareInvitation.tsx`, `app/src/components/SkincareStories.css`, `app/src/pages/SkincareStories.tsx`, `app/src/pages/ShareExperience.tsx` |
| Formulation note and shared editorial styles | `app/src/components/FormulationNote.tsx`, `app/src/components/FormulationNote.css`, `app/src/data/editorialDefaults.ts`, `app/src/pages/RoundTwo.css`, `app/src/pages/Home.tsx` |
| Handover | `docs/implementation/SHENERIO_CLIENT_EXPERIENCE_REFINEMENT.md` and the rendered evidence and test summaries in `docs/implementation/client-experience/` |

## Pending approvals and services

- Confirm the official logo asset and review the new newsletter and formulation-note copy. Current photography uses existing SHENERIO project assets and illustrative photography.
- Confirm product-specific ingredient associations and final manufacturer INCI before publishing those details in the product accordions.
- The main storefront API returned zero approved reviews, media and before-and-after records at handover. Publication needs genuine submissions with reviewed permissions and evidence.
- Newsletter registration and unsubscribe work through the store API. Marketing email delivery remains unconfigured.

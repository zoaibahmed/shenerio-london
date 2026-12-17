# SHENERIO final UX corrections

The review site is running on [localhost:3000](http://localhost:3000/). The API on port 4000 remains connected to the existing Atlas database. Changes are local on `codex/client-feedback-round-2`.

| Client request | Review result |
| --- | --- |
| Logo and palette | The existing SHENERIO wordmark treatment and the blush menu photograph remain in place. Official wordmark artwork awaits verification. |
| Country selection | United Kingdom and Bangladesh persist and follow the same approved delivery rules as checkout. Both currently have zero approved delivery methods in Atlas. GBP remains the store currency. The default delivery announcement now directs customers to check availability. |
| Key Ingredients | The large image and overlapping application photograph remain. Selected controls use a check mark and other selections use chevrons. Photos illustrate general cosmetic materials and application. Product associations and full INCI are gated by approval. |
| Newsletter popup | Verified the rectangular popup on desktop and mobile. Consent, subscription persistence and Escape dismissal passed. |
| Formulation note | Verified “A Note on Our Formulations” with the supplied LUMICLEAR packs and a credited texture photograph. The product sequence replaces efficacy wording in the default note. |
| Homepage newsletter | The approved editorial layout now uses a skincare application photograph to distinguish it from the hand-care popup. |
| Skincare Stories | The public invitation and guest submission page use credited skincare application photography. The authenticated CTA takes the customer to the active form. Moderation and withdrawal were verified with isolated test records. |
| Three PDF chapters | Matched the rendered paragraphs to the retained PDF transcription. Our Story now opens with Regent Street, Our Future uses an everyday care photograph, and the founder’s letter retains its London architectural detail. The 2030 and 2035 initiatives are presented as aspirations. |

The seven main menu items are present. Our House opens four chapter links, and Skincare Stories has its own link. The menu resets to the top, locks background scrolling, contains keyboard focus and returns it on Escape. The internal scrolling area remains usable on shorter screens. The London × South Korea composition remains available on the homepage.

Photographs are drawn from the existing licensed and attributed library. Asset details are in [image credits](../../app/CREDITS.md). Editorial photos depict skincare routines and cosmetic textures. Client approval of final photography and ingredient content is still needed. Customer stories and results require genuine submissions and publication consent.

## Before and after

| Area | Before | Desktop | Mobile |
| --- | --- | --- | --- |
| Menu | [Before](final-ux/menu-before.png) | [After](final-ux/menu-after-1440.png) | [After](final-ux/menu-after-390.png) |
| Skincare Stories | [Before](final-ux/stories-before.png) | [After](final-ux/stories-after-1440.png) | [After](final-ux/stories-after-390.png) |
| Story submission | [Before](final-ux/share-before.png) | [After](final-ux/share-after-1440.png) | [After](final-ux/share-after-390.png) |
| Homepage ingredients | [Before](final-ux/ingredients-before.png) | [After](final-ux/ingredients-after-1440.png) | [After](final-ux/ingredients-after-390.png) |

The [Formulation atlas](final-ux/atlas-1440.png), [newsletter popup](final-ux/integration/newsletter-popup-desktop.png), [formulation note](final-ux/integration/formulation-note-desktop.png) and [homepage newsletter](final-ux/integration/newsletter-home-desktop.png) were also captured.

## Verification

- Frontend and backend builds and lint passed. All 38 frontend content tests and the backend regression suite passed. The frontend build retains existing Tailwind utility and admin bundle size warnings.
- Verified menu opening on 29 storefront routes and 54 additional responsive route checks across 1440, 1024, 768, 390, 375 and 720 px. The menu also passed at 720 CSS px to check reflow equivalent to 200% zoom on a 1440 px viewport. Touch was emulated in Chromium.
- The browser integration suite passed 65 route and viewport combinations, newsletter storage, private submission, approval, public display and withdrawal. The customer and admin authentication and checkout journeys passed.
- Delivery tests confirmed approved Bangladesh delivery appears in the selector and in the checkout quote at the configured GBP rate. Draft delivery rules stayed private. These records were created in a disposable local database.
- Automated accessibility scans passed for the menu, new story layouts, ingredient controls and revised atlas. See [browser results](final-ux/browser-results.json) and [country and ingredient checks](final-ux/country-motion-results.json).
- The test used Chromium and viewport-based zoom reflow. Physical-device testing and browser toolbar zoom were outside this run.

No changes were pushed or deployed.

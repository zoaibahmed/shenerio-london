# SHENERIO London: GitHub, Cloudflare and hosted backend deployment

Date: 17 December 2026
Status: **Code complete and pushed; hosting handed to the owner's VPS.** The owner chose to host the storefront, Admin and API on their own VPS and domain (section 9), instead of Render. Render could not read the private repository, and no Render service was created. The Cloudflare project `shenerio-london` remains deployed and password-protected, with no backend attached. The online Stripe, Admin and role tests run once the VPS is live (section 9).

## 1. Findings from the takeover inspection

| Area | Finding (verified) |
| --- | --- |
| Project | `app/` is the Vite/React/TypeScript storefront and Admin (hash routes, e.g. `#/admin`). `backend/` is the NestJS 12 + Mongoose 9 API, which uses Stripe 23, nodemailer, multer and bcrypt. The design target is Node 24. |
| Backend runtime | Long-running process with `setInterval` workers: payment-hold expiry every 60 s, order notifications and password-recovery mail. It also needs the native `bcrypt` module, Mongoose TCP connections to Atlas, local-disk product uploads (`backend/uploads/`) and customer uploads in GridFS. **This cannot run unchanged on Cloudflare Pages or Workers.** Cloudflare Containers requires a paid Workers plan, so it was not used. |
| Session design | Production uses `__Host-` cookie sessions and the same origin for storefront and API (`deploy/production/Caddyfile`). The API accepts only requests that a local HTTPS reverse proxy forwards. |
| Test-payment gating | Stripe Test checkout, test refunds and test records were hard-limited to a **loopback** database and a **localhost** storefront (`sandboxCheckoutEnabled`, `storefrontOrigin('test')`). |
| Old public site | `https://shenerio.pages.dev` belongs to Cloudflare account `9ed83…`. GitHub Actions in `britsync07-prog/SHENERIO` deployed it; the last successful run was 16 Nov 2026. Neither the local Cloudflare login (`984cd…`) nor the GitHub login (`zoaibahmed`) can manage it. **It was left untouched.** |
| API returned HTML (root cause) | No backend was deployed and there was no API route. Cloudflare Pages' single-page fallback therefore served `index.html` for `/api/v1/health` (verified again: HTTP 200 `text/html`). |
| Existing repositories | `zoaibahmed/simple_shenario` (origin) and `britsync07-prog/SHENERIO` are both **PUBLIC**. Neither is suitable as the private project repository. |
| Branch history | Local `main` is an older, unrelated 23-commit history. The active lineage is `codex/client-feedback-round-2`, on top of `origin/main`. Neither was rewritten. |

## 2. Repository

| Item | Value |
| --- | --- |
| URL | https://github.com/zoaibahmed/shenerio-london |
| Visibility | **PRIVATE** (verified with `gh repo view`) |
| Branches | `main` (default) and `deploy/staging`, both at the latest commit |
| Latest commit | `a569a2c` *Hosted test deployment: Cloudflare Pages API gateway, Render blueprint and guarded hosted-test mode*, plus this report's commit |
| History | `0995cc6`, `4ecf6ae` (existing), then `150aef4` backend, `1302f4d` storefront/Admin, `befeb43` docs/deploy and `a569a2c` hosting |
| Fresh-checkout build | Passed. A clean clone ran `npm ci` and `npm run build` for `backend/` and for `app/`, with the hosted environment variables. |

### Secret checks

- All refs were scanned with patterns for Stripe keys (`sk_`, `rk_`, `whsec_`), Atlas URIs with credentials, AWS/GitHub/Slack tokens, private keys and SMTP passwords. **No real secret was found.** The only hits were 30 `mongodb://127.0.0.1` URIs for local disposable test replica sets.
- Working tree: no hard-coded secrets in source. The built bundle contains `whsec_` only inside input-validation patterns, and no localhost API address in the hosted build.
- These files are ignored and not committed: `backend/.env`, `backend/.env.staging`, `backend/.admin-review.env`, `app/.env.local`, `.env.hosted-test-access`, `backend/uploads/`, `node_modules/` and `dist/`.
- Stripe identifiers in tests are fixtures only (`acct_SHENERIOFixture`, `cs_test_contract`). Emails in docs and tests use `example.com` and `.invalid` addresses.
- **Credential rotation:** nothing found requires rotation. However, both **public** repositories publish the full client source and design history. Make them private, or archive them (section 8).

## 3. Cloudflare

| Item | Value |
| --- | --- |
| Pages project | `shenerio-london`, account `984cd2fd…` (britsyncuk) |
| Public URL | **https://shenerio-london.pages.dev** |
| Deployment | `f67d01d4` (Direct Upload with Functions bundle, 183 files). https://f67d01d4.shenerio-london.pages.dev |
| Build | `cd app && npm ci && npm run build` with `VITE_API_URL=/api/v1`, `VITE_COOKIE_SESSIONS=true`, `VITE_CONTACT_ENDPOINT=/api/v1/contact`, `VITE_CHAT_ENDPOINT=/api/v1/chat` and `VITE_CLIENT_REVIEW=0`. Output is `app/dist`; Functions are in `app/functions`. |
| Pages secrets | `EDGE_PROXY_SECRET`, `STAGING_ACCESS_USER` and `STAGING_ACCESS_PASSWORD`, uploaded from stdin and never printed. `API_ORIGIN` is pending (Render URL). |
| CI/CD | `docs/deployment/deploy-pages.yml.example`. It deploys `main` to production and `deploy/staging` to a preview, and refuses to deploy a bundle that contains a localhost API address or secret material. Activating it requires the `workflow` scope and a `CLOUDFLARE_API_TOKEN` (section 8). `CLOUDFLARE_ACCOUNT_ID` is already set as a repository secret. |

**Direct Upload rather than the Cloudflare Git app:** the Git integration needs the Cloudflare GitHub app installed on the `zoaibahmed` account, which is a dashboard OAuth step. The GitHub Actions + Wrangler workflow is a supported alternative that keeps build checks in the repository.

### Live verification (17 Dec 2026)

| Request | Without site password | With site password |
| --- | --- | --- |
| `/` | 401 (access restricted) | 200 `text/html` (storefront) |
| `/api/v1/health` | 503 `application/json` `{"message":"The store service is not connected yet."}` | same |
| `/api/v1/products` | 401 | 503 `application/json` (gateway honest until the backend is attached) |
| `/api/other` | 401 | 404 `application/json` |

**The API routing defect is fixed.** API paths never return `index.html` now. When `API_ORIGIN` is set, the same gateway forwards them to the real API.

### Rollback

- Cloudflare dashboard → Workers & Pages → `shenerio-london` → Deployments, then *Rollback* on any earlier deployment. Alternatively, redeploy a known commit: `git checkout <sha>`, build `app/` with the variables above, then `wrangler pages deploy app/dist --project-name shenerio-london --branch main`.
- Render: Dashboard → service → Events, then *Rollback* to an earlier deploy.
- Repository: `git revert <sha>` on `main`. History is never force-pushed.

## 4. Backend hosting design (Render free tier, chosen by the owner)

```
Browser ──HTTPS──> shenerio-london.pages.dev
                     ├─ static storefront/Admin (Pages)
                     ├─ _middleware.ts: site-access password (test store), except Stripe events + health
                     └─ /api/* ── functions/api/[[path]].ts ──HTTPS + x-shenerio-edge secret──> Render NestJS API ──TLS──> Atlas shenerio_staging
Stripe (test) ──> https://shenerio-london.pages.dev/api/v1/payment-events/GB/stripe/test (signature-verified by the API)
```

- **Same origin** preserves the `__Host-` cookie sessions and the existing Origin/CSRF check unchanged. No CORS is opened.
- **Hosted test mode** (`backend/src/hosted-test.ts`) starts only when every one of these holds: `SHENERIO_HOSTED_TEST=true`; not production; not client review; database exactly `shenerio_staging` on an Atlas `mongodb+srv` URI; a gateway secret of at least 32 characters; matching public HTTPS `FRONTEND_ORIGIN`, `API_PUBLIC_URL` and `STOREFRONT_URL`; cookie sessions; SMTP mail; live checkout and live refund approvals off; no local owner login; distinct secrets. It then opens the existing isolated review workspace, which provides Stripe **Test** checkout, test refunds and test-record visibility. Production behaviour and the production checks in `production-configuration.ts` are unchanged.
- **Gateway trust** (`backend/src/auth/edge-gateway.ts`) uses a timing-safe secret comparison. The secret header is removed before handlers see it. Rate limits use the visitor IP that the gateway forwards. Requests without the secret are refused, except the status-only `GET /api/v1/health`.
- Owner setup and product import select `shenerio_staging` only after the same assertion passes.

### Verified locally against the real Atlas staging database

| Check | Result |
| --- | --- |
| Start with `backend/.env.staging` (hosted-test mode, Atlas `shenerio_staging`) | Started; Atlas connected |
| `GET /api/v1/health` (no gateway) | 200 `{"status":"ok","database":"connected","isolatedTest":true,"clientReview":false,"hostedTest":true}` |
| `GET /api/v1/products` without the secret / with a forged secret | 403 / 403 |
| `GET /api/v1/products` with the gateway secret | 200 |
| `POST /api/v1/contact` with the secret but a foreign Origin | 403 |
| Product import into `shenerio_staging` | LUMICLEAR Target Serum 2490p (£24.90) and Radiance Cream 2990p (£29.90), GBP, stock 0 |
| `node --test test/hosted-test.test.cjs` | 17/17 pass |
| `node --test test/pricing.test.cjs` | 4/4 pass |
| `npm run lint`, `npm run build` (backend); `typecheck`, `build` (app) | Pass |

The local test API was stopped afterwards, so it does not run background jobs against the staging database alongside Render.

### Render free-tier limits (accepted for a test environment, not for live selling)

- The service sleeps after 15 minutes without traffic, and the first request then takes about 50 s. The 60-second payment-hold expiry job pauses while the service sleeps and catches up when it wakes.
- The disk is ephemeral. Product photos uploaded through Admin are lost on redeploy. Use HTTPS image links, or the bundled `/assets/...` images, for the test store. Customer uploads are in GridFS and persist.
- There is no fixed outbound IP, so Atlas Network Access must allow `0.0.0.0/0` for this database user. Use a dedicated, least-privilege Atlas user for `shenerio_staging` (section 8).

## 5. Stripe Test Mode

| Item | Status |
| --- | --- |
| Live Mode | **Not enabled.** Hosted test mode refuses to start if live approvals are set. Live Stripe endpoints also stay limited to `NODE_ENV=production`. |
| Test webhook URL | `https://shenerio-london.pages.dev/api/v1/payment-events/GB/stripe/test` |
| Events handled | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed` |
| Keys | Entered by the Owner in Admin → Payment Setup → Test. Stored encrypted with `STRIPE_SETTINGS_ENCRYPTION_KEY`, which lives only in Render. |
| Online payment, failure, cancellation and refund rehearsal | **Not yet run.** It needs the backend online and the Owner's Test keys. |

## 6. What works online now, what is tested, what remains

- **Online and verified:** the private repository; the Pages site with its access password; the API gateway with honest JSON errors (routing defect fixed).
- **Tested locally against Atlas staging:** hosted-test API start, gateway trust, Origin check, health, product catalogue and prices.
- **Not yet done (blocked on sign-ins):** the Render deployment, the online health response from the real API, Admin login online, Stripe Test payment, refund, failed payment, cancellation and stock-hold rehearsal, and the four-role and UK/BD isolation checks online.
- **Missing client information:** Bangladesh prices (awaiting approval); SHENERIO's own Stripe account; SSLCOMMERZ merchant onboarding; production hostname; approved order sender/email domain; courier contracts; tax and policy sign-off (see `SHENERIO_UK_BANGLADESH_LIVE_LAUNCH.md`).
- **UK readiness:** the test environment is ready to attach. Live selling is blocked on the SHENERIO Stripe account, a production host (Render free is not suitable), production Atlas with backups, and owner MFA/email verification.
- **Bangladesh readiness:** no live payments; COD and SSLCOMMERZ stay closed until approved provider access exists.

## 7. Files changed in this deployment

- `app/functions/api/[[path]].ts` (new): same-origin API gateway.
- `app/functions/_middleware.ts` (new): test-store access password.
- `backend/src/hosted-test.ts` (new) and `backend/src/auth/edge-gateway.ts` (new).
- `backend/src/auth/browser-session.ts`, `backend/src/commerce/markets.ts`, `backend/src/commerce/stripe-settings.service.ts`, `backend/src/commerce/stripe-settings.controller.ts`, `backend/src/app.module.ts`, `backend/src/main.ts`, `backend/src/health.controller.ts`.
- `backend/scripts/create-admin.cjs` and `backend/scripts/import-products.cjs`: staging database selection behind the same assertion.
- `backend/test/hosted-test.test.cjs` (new).
- `render.yaml` (new) and `docs/deployment/deploy-pages.yml.example` (replaced; it now targets `shenerio-london`).

## 8. Actions needed from the account owners

1. **Render:** sign in at render.com with GitHub (`zoaibahmed`) and allow access to `shenerio-london`. Choose New → Blueprint → `shenerio-london`, then Apply. When Render asks for the secret values, paste them from the private file `D:\new-client\backend\.env.staging`. Send the resulting `https://….onrender.com` URL so it can be set as the Pages `API_ORIGIN`.
2. **MongoDB Atlas:** under Network Access, allow `0.0.0.0/0`, because Render free has no fixed IP. Preferably, create a database user restricted to `shenerio_staging` and swap it into the Render `MONGODB_URI`.
3. **Owner account for the test store:** in PowerShell, from `D:\new-client\backend`, set `INITIAL_ADMIN_EMAIL` to the owner's real mailbox and `INITIAL_ADMIN_PASSWORD` (16+ characters), then run `node --env-file=.env.staging scripts/create-admin.cjs`.
4. **Stripe (Britsync Test account only):** in Admin → Payment Setup → Test, enter the Test publishable and secret keys. In the Stripe Dashboard (Test mode), add the webhook URL from section 5 with the listed events, then paste its signing secret into Payment Setup.
5. **CI/CD (optional):** run `gh auth refresh -h github.com -s workflow`. Create a Cloudflare API token with *Pages: Edit* and add it with `gh secret set CLOUDFLARE_API_TOKEN -R zoaibahmed/shenerio-london`. The workflow template can then be activated.
6. **Old public repositories:** make `zoaibahmed/simple_shenario` private. Ask the owner of `britsync07-prog/SHENERIO` to do the same.

The site-access user is `shenerio`; its password is in `D:\new-client\.env.hosted-test-access` (private and untracked).

## 9. VPS deployment (owner's choice, 17 December 2026)

The owner decided to deploy on their own VPS with a domain. These changes prepare for that:

- **Hosted test mode behind Caddy.** `backend/src/hosted-test.ts` now accepts either trusted front: the Cloudflare gateway secret, or `STRIPE_LOOPBACK_HTTPS_PROXY=true` (Caddy on the same machine). In the Caddy layout the API binds to `127.0.0.1` only (`backend/src/main.ts`). All other hosted-test safeguards are unchanged.
- **VPS kit in `deploy/vps/`:**
  - `README.md`: step-by-step guide (domain, Node 24, Caddy, deploy key, release, env, systemd, owner account, Stripe Test, smoke check, update and rollback).
  - `Caddyfile.test-store`: HTTPS and a tester login, with Stripe events and health left open. Caddy strips the site login before it reaches the API.
  - `test-store.env.example` and `generate-secrets.sh`.
  - `shenerio-test-api.service`: systemd unit with persistent uploads in `/var/lib/shenerio`.
  - `smoke-test-store.mjs`: external post-deploy check.
- **`deploy/production/build-release.sh`** now sets the contact and chat endpoints. It also refuses to stage a storefront bundle that contains a localhost API address or secret material.

### Verified (local machine, real Atlas `shenerio_staging`, VPS layout simulated as Caddy forwards)

| Check | Result |
| --- | --- |
| API start in VPS hosted-test layout | Started; Atlas connected |
| `GET /api/v1/health` | 200 `{"status":"ok","database":"connected","isolatedTest":true,"clientReview":false,"hostedTest":true}` |
| `GET /api/v1/products` over plain HTTP (not via proxy) | 403 |
| `GET /api/v1/products` with `X-Forwarded-Proto: https` from loopback (Caddy) | 200, 2 products |
| `GET /api/v1/checkout/options?country=GB` | 200; `liveCardAvailable:false`; `stripeTestAvailable:false` until the owner enters Test keys |
| `POST /api/v1/contact` with a foreign Origin | 403 |
| `GET /api/v1/users/me`, `GET /api/v1/admin/stripe/test` without sign-in | 401, 401 |
| API reachable on the LAN address (192.168.x.x:4101) | Refused; bound to loopback only |
| Backend `build`, `lint`; `hosted-test.test.cjs` | Pass; 19/19 |
| Backend `pricing.test.cjs` | 4/4 |
| App `typecheck`, `lint` (includes `app/functions`), `test:content` | Pass; 39/39 |

### Not run here

- **Backend integration suites** (`npm test`, OTP, recovery, admin-login, product-editor, markets, phase 2/3, stage 4 payments, Stripe/SSLCOMMERZ contracts, stock audit, store operations). They require a disposable local MongoDB replica set and a running isolated API, and they deliberately refuse Atlas. MongoDB is not installed on this machine.
- **The Caddy configuration itself.** Caddy is not installed here. `smoke-test-store.mjs` checks it on the VPS.
- **Online Stripe Test payment, failure, cancellation, refund, stock-hold, role and UK/BD isolation checks.** These run after the VPS is live, the owner account exists and the Test keys and webhook are entered (`deploy/vps/README.md` steps 8 and 9).

### Correction found during final checks

- **Cloudflare build fault, now fixed.** The first `shenerio-london` deployment (`f67d01d4`) was built from Git Bash on Windows, which rewrote `VITE_API_URL=/api/v1` to `C:/Program Files/Git/api/v1`, so that storefront could not reach the API. It was rebuilt from PowerShell and redeployed as `302fc316`. The live bundle now contains `"/api/v1"` (verified). Linux builds on a VPS or in CI are not affected. `build-release.sh` and the Pages workflow template now refuse a bundle containing `Program Files/Git`.
- **npm registry.** `app/.npmrc` forced `registry.npmmirror.com`, which timed out. It was removed, and the two lockfile entries now use `registry.npmjs.org`. A clean `npm ci` with an empty cache succeeds.
- **Fresh clone from GitHub (`9e1f2c9`).** `build-release.sh` (with only its Node-24 check bypassed, because this machine has Node 25) completed with exit code 0. It staged `RELEASE_ID`, `backend/` (with production dependencies, 0 vulnerabilities) and `frontend/`, with no localhost address in the bundle. In the clone, backend `hosted-test` + `pricing` tests passed 23/23 and app content tests passed 39/39. Server scripts arrive with Unix line endings.

## 10. Live on the owner's VPS: https://nobleadmin.online (17 December 2026)

The owner's VPS agent deployed the test store with `deploy/vps/AGENT_PROMPT_nobleadmin.md` on a shared server: Ubuntu 24.04.4, host nginx 1.24.0 serving 44 other site names, and one rootless Podman container.

| Item | Value |
| --- | --- |
| Public URL | https://nobleadmin.online (`www` → 301 to the apex). The tester login is user `shenerio`, password held by the owner. |
| DNS | Cloudflare *DNS only*; A records for `@` and `www` → `84.247.164.10` (verified at the authoritative `fay.ns.cloudflare.com`) |
| Release | `test-20261217-1810-d0911c3` at `/srv/shenerio/current` |
| Node.js | Private v24.24.0 in `/opt/node24`; the system Node v22.23.2 is unchanged |
| API | `shenerio-test-api.service` on `127.0.0.1:4100` (port 4000 belongs to another app), MemoryMax 512M, about 150 MiB in use |
| HTTPS | Let's Encrypt via `certbot --nginx`, covering `nobleadmin.online` and `www.nobleadmin.online`, expiring 2027-03-17; `certbot.timer` active |
| Build | Inside `systemd-run --scope` (MemoryMax 1100M), 2m23s; available RAM never fell below about 1.8 GiB |

**Shared-server safety (agent's before/after comparison):** all 44 existing sites returned the same status codes and the Podman container kept running. The only nginx files added were `sites-enabled/nobleadmin.online` and `snippets/shenerio-api-proxy.conf`, with no existing file modified. The only new port and service are `127.0.0.1:4100` and `shenerio-test-api`. There were no firewall, Docker or package-upgrade changes; the only new packages were `apache2-utils` and its two libraries.

### Verified from outside the server (this machine)

| Request | Result |
| --- | --- |
| `GET https://nobleadmin.online/` | 401, `WWW-Authenticate: Basic realm="SHENERIO test store"`, HSTS, `X-Robots-Tag: noindex, nofollow` |
| `GET http://nobleadmin.online/`, `GET https://www.nobleadmin.online/` | 301 → `https://nobleadmin.online/` |
| `GET /api/v1/health` | 200 JSON `{"status":"ok","database":"connected","isolatedTest":true,"clientReview":false,"hostedTest":true}` |
| `GET /api/v1/products` without the tester login | 401 (site lock) |
| `POST /api/v1/payment-events/GB/stripe/test`, unsigned | 401 JSON from the API (reachable without the site login; the signature is enforced) |
| `GET /api/other` | 404 JSON |
| `http://84.247.164.10:4100` from the internet | No connection (API is loopback-only) |

**Known exposure (owner's decision):** the MongoDB user password and the Gmail app password were pasted into a chat during setup. The owner chose to keep them for this test phase; they should be replaced before any production use. The four server secrets were regenerated on the server afterwards.

**Still to do:** create the owner account, run the authenticated `smoke-test-store.mjs`, enter the Stripe Test keys and webhook, then run the online payment, refund, stock and role tests.

## 11. Stock without a warehouse and Admin usability (commit 389b5ad)

- **Built-in "Shop stock" location in each market.** Stock added without choosing a warehouse goes there and can be sold on the website straight away. The warehouse system is unchanged and remains an optional, advanced choice. The built-in location cannot be edited. Stock saved earlier without a location can be moved onto the website with **Add to website stock**.
- **Admin changes:**
  - simpler Add stock form, and a stock panel that shows the key numbers first;
  - Orders gains **Delivered**, **Cancelled** and **All orders** tabs;
  - in the test workspace, Returns and Payment Transactions show test records by default;
  - clearer side panels.
- **Verified locally** on a disposable MongoDB 8.0.17 replica set:
  - the new `backend/test/simple-stock.cjs` passes the flow: add stock, website count, checkout hold, pack, courier booking, dispatch, delivery, return back to stock, refund;
  - the Add stock and Add to website stock forms were used in the browser;
  - the frontend passes type-check, lint, the 39 content tests and the build;
  - the backend passes the build, lint and the 23 unit tests.
- **Existing suites, older failures:** `test/markets.cjs` and `test/phase3-checkout.cjs` stop at steps written before the newer packing and tracking-URL rules. `phase3-checkout.cjs` failed at the same line on the code before this change. Both suites passed their stock, warehouse, checkout, payment-hold and refund steps.

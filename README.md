# SHENERIO London

The complete custom SHENERIO storefront and business-management platform: a React/TypeScript storefront, protected administration portal, and NestJS/MongoDB API.

## Project folders

- `app/`: the active Vite/React application, including the storefront, customer accounts, checkout and admin portal.
- `backend/`: NestJS, TypeScript and Mongoose services, account security, commerce, inventory, support and moderation APIs.
- `docs/implementation/`: implementation notes, actual test findings and development captures.
- `design-review/`: historical design-review materials; these are not the active storefront.

## Run locally

Use Node.js 24 and npm. MongoDB must support transactions (Atlas or a replica set).

In one PowerShell terminal:

```powershell
cd backend
npm ci
Copy-Item .env.example .env
# Configure the private .env before starting the API.
npm run build
npm start
```

Set `MONGODB_URI` to your own connection string and intended database name (`shenario` for the existing project), generate a strong `JWT_SECRET`, and configure SMTP for customer email verification and password recovery. Do not overwrite an existing configured `.env` with the template.

In another terminal:

```powershell
cd app
npm ci
Copy-Item .env.example .env
npm run dev -- --port 3000
```

The frontend template points to the API on port 4000.

- Storefront: http://localhost:3000/
- Admin: http://localhost:3000/#/admin
- Health: http://localhost:4000/api/v1/health
- API docs: http://localhost:4000/api/docs

The root `package.json` is retained from the original project. Install and run the active applications from `app/` and `backend/` as shown above.

## Initial setup

From `backend/`, `npm run products:import` imports the approved LUMICLEAR product information with zero stock. Enter genuine quantities through Products or Inventory in the admin portal. `npm run admin:setup` creates the initial owner using the private setup variables in the backend environment template; remove those setup credentials afterwards.

Administrator and super-administrator accounts use password sign-in. Customer and other staff accounts retain email verification. Actual credentials and database records are not included in this repository.

Product photographs can be uploaded or supplied as image links. Uploaded files are stored under `backend/uploads/`, which is excluded from Git. Preserve and back up runtime uploads separately; configure the API's public URL and persistent storage before hosting it.

## Validation

```powershell
cd app
npm run typecheck
npm run lint
npm run build
npm run test:content
```

```powershell
cd backend
npm run lint
npm run build
```

API and browser mutation suites require a disposable local replica set and isolated test API. They intentionally refuse merchant Atlas data. Backend suites include `npm test`, `npm run test:otp`, `npm run test:admin-login`, `npm run test:recovery`, and `npm run test:product-editor`; browser test scripts live in `app/scripts/`. See the implementation notes for their tested environment and limits.

## Hosting and integrations

- **VPS (recommended):** follow [`deploy/vps/README.md`](deploy/vps/README.md). It runs the storefront, Admin and API on one server behind Caddy (automatic HTTPS) as a protected **test store** with Stripe Test Mode only, using the `shenerio_staging` Atlas database. Check it with `deploy/vps/smoke-test-store.mjs`.
- **Production selling** uses `deploy/production/` with a separate `shenerio_production` database, SHENERIO's own Stripe account and the owner approvals in `docs/implementation/SHENERIO_UK_BANGLADESH_LIVE_LAUNCH.md`. Live card payments and live Cash on Delivery are not activated.
- **Cloudflare Pages + separate API host (alternative):** `app/functions/` contains a same-origin `/api/*` gateway and a site-access password, `render.yaml` describes a free-tier API service, and `docs/deployment/deploy-pages.yml.example` is a GitHub Actions deploy workflow. See `docs/implementation/SHENERIO_CLAUDE_GITHUB_CLOUDFLARE_DEPLOYMENT.md`.

Environment files, credentials, dependencies, build caches, temporary QA services and local uploads are intentionally excluded. Safe environment templates are included for both applications and for each deployment layout.

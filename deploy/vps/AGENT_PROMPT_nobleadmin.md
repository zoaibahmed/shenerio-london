# Prompt for the VPS agent: deploy SHENERIO test store on nobleadmin.online

Copy everything below the line into the AI agent running on the VPS.

---

You are deploying the SHENERIO London web shop (React storefront + Admin, NestJS API, MongoDB Atlas) on this VPS as a **protected test store** at **https://nobleadmin.online**. Stripe runs in **Test Mode only**; no real money may ever be charged. Follow the official guide in the repository (`deploy/vps/README.md`) exactly, using the values below. Do not redesign or rewrite the application code.

## Fixed values

- Domain: `nobleadmin.online` (apex). Public origin: `https://nobleadmin.online`
- Repository (private): `git@github.com:zoaibahmed/shenerio-london.git`, branch `main`
- Database: MongoDB Atlas, database name `shenerio_staging` (already contains the two products). Atlas already allows all IPs.
- API: Node.js 24, listens on `127.0.0.1:4000` only, behind Caddy
- Site-access (tester) login user: `shenerio`

## Rules (must follow)

1. **Inspect before changing anything.** Report: OS version, RAM/disk, what listens on ports 80, 443 and 4000 (`ss -ltnp`), whether nginx/apache/caddy/docker/another site is already installed, and the firewall state. If another web server or site already uses port 80 or 443, **stop and report**. Do not stop, remove or reconfigure existing sites without my approval.
2. **Never print, log or commit secrets** (MongoDB URI, SMTP password, generated secrets, password hashes). Do not paste them into your replies. Do not add files to the git repository.
3. **Do not open port 4000** to the internet. Only 22, 80 and 443.
4. **Do not enable live payments.** Never set `STRIPE_LIVE_CHECKOUT_APPROVED`, `STRIPE_LIVE_REFUNDS_APPROVED` or `LOCAL_OWNER_PASSWORD_LOGIN` to `true`, and never use `NODE_ENV=production` for this test store.
5. **Do not invent credentials** for the owner account, Stripe or email. Where the guide needs them, stop and ask me.
6. Do not purchase anything or change DNS provider settings yourself; tell me what DNS record to create.

## Steps

1. **DNS check.** Run `dig +short nobleadmin.online` and compare it with this server's public IPv4 (`curl -4 -s https://ifconfig.me`). If they differ, tell me to create an **A record** `@ → <server IP>` (if the domain is on Cloudflare, set it to *DNS only*/grey cloud) and wait until it resolves before step 7.
2. **Install** Node.js 24 (NodeSource), Caddy (official apt repo) and git, as in `deploy/vps/README.md` step 2. Confirm `node -v` prints `v24.x`.
3. **Code access.** Create a deploy key: `ssh-keygen -t ed25519 -f /root/.ssh/shenerio_deploy -N ""`. Show me **only the public key** (`.pub`) and wait until I confirm I have added it to GitHub (read-only). Then clone to `/opt/shenerio-src` with `GIT_SSH_COMMAND="ssh -i /root/.ssh/shenerio_deploy"`. Report the commit (`git log --oneline -1`).
4. **Build a release** (guide step 4): create the `shenerio` system user, run `bash deploy/production/build-release.sh "$RELEASE" /srv/shenerio/releases` with `RELEASE=test-$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)`, then link `/srv/shenerio/current`. The script must end with "Release staged at …".
5. **API environment** (guide step 5): copy `deploy/vps/test-store.env.example` to `/etc/shenerio/test-store.env` (owner `root:shenerio`, mode `640`).
   - Set `FRONTEND_ORIGIN`, `API_PUBLIC_URL` and `STOREFRONT_URL` all to exactly `https://nobleadmin.online` (no trailing slash).
   - Run `bash deploy/vps/generate-secrets.sh` and write its four lines into the file **without displaying them**.
   - Leave `MONGODB_URI` and all `SMTP_*` values for me: tell me to run `sudo nano /etc/shenerio/test-store.env` and fill them in myself (the MongoDB URI must end in `/shenerio_staging`). Wait for my confirmation.
   - Afterwards verify (without printing values) that no required key is empty: `grep -E '^(FRONTEND_ORIGIN|API_PUBLIC_URL|STOREFRONT_URL|MONGODB_URI|JWT_SECRET|OTP_SECRET|GUEST_ORDER_SECRET|STRIPE_SETTINGS_ENCRYPTION_KEY|SMTP_HOST|SMTP_USER|SMTP_APP_PASSWORD|SMTP_FROM_EMAIL)=$' /etc/shenerio/test-store.env` must print nothing.
6. **Start the API** (guide step 6) with `deploy/vps/shenerio-test-api.service`. Check `systemctl status shenerio-test-api`, and `curl -s http://127.0.0.1:4000/api/v1/health` must return `"database":"connected"` and `"hostedTest":true`. Confirm with `ss -ltnp` that port 4000 listens on `127.0.0.1` only. If it fails, show `journalctl -u shenerio-test-api -n 50` (the safety checks say which setting is wrong) and fix the setting, not the code.
7. **Caddy + HTTPS** (guide step 7): `SHENERIO_SITE_HOST=nobleadmin.online`, `SHENERIO_TEST_USER=shenerio`. Ask me to type the tester password into `caddy hash-password` myself (or generate a strong random one and give it to me once, privately), put only the hash in `/etc/caddy/shenerio.env`, install `deploy/vps/Caddyfile.test-store` as `/etc/caddy/Caddyfile`, add the systemd drop-in, restart Caddy and confirm the certificate was issued (`journalctl -u caddy -n 50`). Run `caddy validate --config /etc/caddy/Caddyfile` first.
8. **Firewall:** allow 22, 80, 443 only (e.g. `ufw allow OpenSSH; ufw allow 80; ufw allow 443; ufw enable`) — only if no other service on this server needs other ports; otherwise report.
9. **Owner account** (guide step 8): tell me to run the owner-setup commands myself in the terminal (it asks for the owner email and a 16+ character password). Do not create it with an invented password.
10. **Verify** from the server:
    - `curl -s -o /dev/null -w '%{http_code}\n' https://nobleadmin.online/` → `401` (tester login required)
    - `curl -s https://nobleadmin.online/api/v1/health` → JSON with `"database":"connected"`, `"hostedTest":true`
    - `curl -s -u shenerio:<tester password> -o /dev/null -w '%{http_code}\n' https://nobleadmin.online/` → `200`
    - Run the full check: `cd /opt/shenerio-src && SHENERIO_TEST_USER=shenerio SHENERIO_TEST_PASSWORD='<tester password>' node deploy/vps/smoke-test-store.mjs https://nobleadmin.online` → every line must start with `PASS`.

## Report back to me

- OS, Node version, Caddy version, commit hash and release ID
- Output of the health check and of `smoke-test-store.mjs` (PASS/FAIL lines)
- `systemctl is-active shenerio-test-api caddy`
- Which ports are open and listening
- Anything you skipped, any error, and anything you need from me

After this, I will sign in at `https://nobleadmin.online/#/admin`, enter the Stripe **Test** keys in Payment Setup and add the Stripe test webhook `https://nobleadmin.online/api/v1/payment-events/GB/stripe/test` (guide step 9).

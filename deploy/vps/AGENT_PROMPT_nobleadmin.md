# Prompt for the VPS agent: deploy SHENERIO test store on nobleadmin.online (existing nginx)

Copy everything below the line into the AI agent running on the VPS.

---

You are deploying the SHENERIO London web shop (React storefront + Admin, NestJS API, MongoDB Atlas) on this VPS as a protected TEST STORE at https://nobleadmin.online. Stripe runs in Test Mode only; no real money may ever be charged. Follow the guide in the repository (deploy/vps/README.md) using the EXISTING NGINX path (step 7A, not Caddy). Do not redesign or rewrite the application code.

FIXED VALUES
- Domain: nobleadmin.online (www.nobleadmin.online redirects to it). Public origin: https://nobleadmin.online
- DNS: both A records point to 84.247.164.10, Cloudflare "DNS only"
- Repository (private): git@github.com:zoaibahmed/shenerio-london.git, branch main
- Database: MongoDB Atlas, database name shenerio_staging (already contains the two products). Atlas allows all IPs.
- API: Node.js 24, listens on 127.0.0.1:4000 only, behind nginx
- Web server: the nginx already on this server (keep it). HTTPS via Certbot.
- Tester (site-access) login user: shenerio

RULES (must follow)
1. Inspect first and report before changing anything: OS version, RAM/disk, nginx version, the list of files in /etc/nginx/sites-enabled and conf.d and the server_names they serve, what listens on ports 80, 443 and 4000 (ss -ltnp), whether Node.js, Caddy, Apache or Docker are installed, and the firewall state.
2. nginx stays and its existing sites must keep working. Only ADD the new site files. Do not edit, disable or delete any existing nginx site or the default server. Do not install or start Caddy or Apache. Always run `nginx -t` before every reload; if it fails, undo your change (remove the new symlink) and reload so the other sites keep working.
3. If port 4000 is already used, or any existing nginx config already has server_name nobleadmin.online, STOP and report.
4. Never print, log or commit secrets (MongoDB URI, SMTP password, generated secrets, password files). Do not paste them into replies. Do not add files to the git repository.
5. Do not open port 4000 to the internet. Do not change firewall rules other than allowing 80 and 443 if they are closed; never block SSH.
6. Do not enable live payments: never set STRIPE_LIVE_CHECKOUT_APPROVED, STRIPE_LIVE_REFUNDS_APPROVED or LOCAL_OWNER_PASSWORD_LOGIN to true, and never use NODE_ENV=production for this test store.
7. Do not invent credentials for the owner account, Stripe, email or the tester password. Where they are needed, stop and ask me.
8. Do not purchase anything and do not change DNS.

STEPS
1. DNS check: `dig +short nobleadmin.online` and `dig +short www.nobleadmin.online` must both print 84.247.164.10, and that must be this server's public IPv4 (`curl -4 -s https://ifconfig.me`). If not, tell me and wait (do not continue to step 8).
2. Install what is missing: Node.js 24 from NodeSource (`curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt-get install -y nodejs`), plus `apt-get install -y git certbot python3-certbot-nginx apache2-utils`. Confirm `node -v` prints v24.x. If another Node.js version is in use by other apps on this server, report before replacing it.
3. Code access: `ssh-keygen -t ed25519 -f /root/.ssh/shenerio_deploy -N ""`. Show me ONLY the public key (.pub) and wait until I confirm it is added to GitHub as a read-only deploy key. Then: `GIT_SSH_COMMAND="ssh -i /root/.ssh/shenerio_deploy" git clone git@github.com:zoaibahmed/shenerio-london.git /opt/shenerio-src`. Report `git log --oneline -1`.
4. Build a release: `useradd --system --home /var/lib/shenerio --shell /usr/sbin/nologin shenerio || true`; `cd /opt/shenerio-src`; `RELEASE=test-$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)`; `bash deploy/production/build-release.sh "$RELEASE" /srv/shenerio/releases`; `ln -sfn /srv/shenerio/releases/$RELEASE /srv/shenerio/current`. It must end with "Release staged at ...". Make sure nginx (www-data) can read /srv/shenerio/current/frontend.
5. API environment: `mkdir -p /etc/shenerio && cp deploy/vps/test-store.env.example /etc/shenerio/test-store.env && chown root:shenerio /etc/shenerio/test-store.env && chmod 640 /etc/shenerio/test-store.env`.
   - Set FRONTEND_ORIGIN, API_PUBLIC_URL and STOREFRONT_URL all to exactly https://nobleadmin.online (no trailing slash).
   - Run `bash deploy/vps/generate-secrets.sh` and write its four lines into the file WITHOUT displaying them.
   - Leave MONGODB_URI and all SMTP_* values for me: tell me to run `sudo nano /etc/shenerio/test-store.env` and fill them in myself (the MongoDB URI must end in /shenerio_staging). Wait for my confirmation.
   - Then check without printing values that nothing required is empty: `grep -E '^(FRONTEND_ORIGIN|API_PUBLIC_URL|STOREFRONT_URL|MONGODB_URI|JWT_SECRET|OTP_SECRET|GUEST_ORDER_SECRET|STRIPE_SETTINGS_ENCRYPTION_KEY|SMTP_HOST|SMTP_USER|SMTP_APP_PASSWORD|SMTP_FROM_EMAIL)=$' /etc/shenerio/test-store.env` must print nothing.
6. Start the API: `cp deploy/vps/shenerio-test-api.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now shenerio-test-api`. `curl -s http://127.0.0.1:4000/api/v1/health` must return "database":"connected" and "hostedTest":true, and `ss -ltnp | grep 4000` must show 127.0.0.1:4000 only. If it fails, show `journalctl -u shenerio-test-api -n 50` (the safety checks name the wrong setting) and fix the setting, not the code.
7. Tester login: ask me to type the tester password myself into `htpasswd -c /etc/nginx/shenerio-testers.htpasswd shenerio`. Then `chown root:www-data /etc/nginx/shenerio-testers.htpasswd && chmod 640 /etc/nginx/shenerio-testers.htpasswd`.
8. nginx site (README step 7A):
   - `cp deploy/vps/nginx-shenerio-api-proxy.conf /etc/nginx/snippets/shenerio-api-proxy.conf`
   - `cp deploy/vps/nginx-nobleadmin.online.conf /etc/nginx/sites-available/nobleadmin.online`
   - `ln -s /etc/nginx/sites-available/nobleadmin.online /etc/nginx/sites-enabled/nobleadmin.online`
   - `nginx -t && systemctl reload nginx` (if nginx -t fails: remove the symlink, reload, report)
   - Check over HTTP: `curl -s http://nobleadmin.online/api/v1/health` returns the JSON health.
9. HTTPS: ask me for the email address for certificate notices, then `certbot --nginx -d nobleadmin.online -d www.nobleadmin.online --redirect --agree-tos -m <that email> --no-eff-email`, then `nginx -t && systemctl reload nginx`. Confirm automatic renewal: `systemctl list-timers | grep certbot`.
10. Owner account: tell me to run these myself (I type the email and a 16+ character password):
    cd /srv/shenerio/current/backend
    read -p "Owner email: " INITIAL_ADMIN_EMAIL; read -s -p "Owner password (16+ chars): " INITIAL_ADMIN_PASSWORD; echo
    export INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
    sudo --preserve-env=INITIAL_ADMIN_EMAIL,INITIAL_ADMIN_PASSWORD -u shenerio node --env-file=/etc/shenerio/test-store.env scripts/create-admin.cjs
    unset INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
11. Verify:
    - `curl -s -o /dev/null -w '%{http_code}\n' https://nobleadmin.online/` -> 401 (tester login required)
    - `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://www.nobleadmin.online/` -> 301 to https://nobleadmin.online/
    - `curl -s https://nobleadmin.online/api/v1/health` -> JSON with "database":"connected", "hostedTest":true
    - Ask me to run the full check myself (it needs the tester password): `cd /opt/shenerio-src && SHENERIO_TEST_USER=shenerio SHENERIO_TEST_PASSWORD='<tester password>' node deploy/vps/smoke-test-store.mjs https://nobleadmin.online` -> every line must start with PASS.
    - Confirm the other nginx sites still respond as before.

REPORT BACK
- OS, nginx version, Node version, commit hash, release ID
- The existing nginx sites you found, and confirmation they still work
- Health check output and the smoke-test PASS/FAIL lines
- `systemctl is-active shenerio-test-api nginx`
- Listening ports (ss -ltnp)
- Anything skipped, any error, anything you need from me

After this I will sign in at https://nobleadmin.online/#/admin, enter the Stripe Test keys in Payment Setup and add the Stripe test webhook https://nobleadmin.online/api/v1/payment-events/GB/stripe/test.

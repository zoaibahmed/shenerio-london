# Prompt for the VPS agent: deploy SHENERIO test store on nobleadmin.online (shared server)

Copy everything below the line into the AI agent running on the VPS.

---

You are deploying the SHENERIO London web shop (React storefront + Admin, NestJS API, MongoDB Atlas) on this VPS as a protected TEST STORE at https://nobleadmin.online. Stripe runs in Test Mode only; no real money may ever be charged. Use the repository guide (deploy/vps/README.md, nginx step 7A) as reference, but these instructions take priority. Do not redesign or rewrite the application code.

THIS SERVER IS SHARED. MANY OTHER WEBSITES AND SYSTEMS RUN HERE (nginx, Docker containers and more). THE MOST IMPORTANT RULE: NOTHING THAT ALREADY RUNS ON THIS SERVER MAY BE CHANGED, STOPPED, RESTARTED, UPGRADED OR BROKEN. If any step could affect an existing system, STOP and ask me first. When in doubt, do not do it.

## PROTECT EXISTING SYSTEMS (mandatory)

Forbidden without my explicit approval:
- `apt upgrade`, `apt full-upgrade`, `apt autoremove`, `do-release-upgrade`, or upgrading/removing ANY existing package. Only `apt-get install` of the specific new packages named below, and only if they are not already installed.
- Installing, replacing or changing the system Node.js, npm, pm2, nvm or any global npm package. Node.js 24 for SHENERIO goes in its own folder (/opt/node24) and is used only by SHENERIO.
- Any Docker command that changes state: `docker stop/start/restart/rm/kill/run/compose up/down/pull/prune/network/volume`, editing docker-compose files, or restarting the Docker service. Read-only commands only: `docker ps`, `docker inspect`, `docker port`.
- `systemctl restart nginx`, `systemctl stop nginx`, editing nginx.conf, editing/disabling/deleting any existing site in /etc/nginx (sites-available, sites-enabled, conf.d, snippets). Only ADD the new files listed below and use `systemctl reload nginx` after `nginx -t` passes.
- Any firewall change (ufw, iptables, nftables, firewalld). Docker manages iptables; changing firewall rules can break containers. Ports 80/443 are already open because nginx serves sites.
- Rebooting, changing kernel/sysctl settings, swap, cron jobs of other systems, SSH configuration, users other than the new `shenerio` system user, or anything in other applications' folders.
- Using a port that is already in use, or binding anything to 0.0.0.0.
- Running Certbot in `--standalone` or `--webroot` mode, or with any domain other than nobleadmin.online and www.nobleadmin.online.
- Printing, logging or committing secrets (MongoDB URI, SMTP password, generated secrets, password files).

Mandatory safety steps:
1. BEFORE any change, take a snapshot and save it in /root/shenerio-preflight/ (create the folder):
   - `tar czf /root/shenerio-preflight/nginx-etc-backup.tgz /etc/nginx`
   - `nginx -T > /root/shenerio-preflight/nginx-T-before.txt 2>&1`
   - `docker ps --format '{{.Names}}\t{{.Status}}\t{{.Ports}}' > /root/shenerio-preflight/docker-before.txt 2>&1` (if Docker exists)
   - `ss -ltnp > /root/shenerio-preflight/ports-before.txt`
   - `systemctl list-units --type=service --state=running > /root/shenerio-preflight/services-before.txt`
   - The list of every server_name served by nginx, and for each one its current HTTP status: `curl -s -o /dev/null -w '%{http_code}' -H 'Host: NAME' http://127.0.0.1/` (and https where it has a certificate, using `--resolve NAME:443:127.0.0.1`). Save as /root/shenerio-preflight/sites-before.txt.
2. Find out HOW nginx runs: is it the host systemd service (`systemctl status nginx`, `/etc/nginx` used) or inside a Docker container that publishes ports 80/443 (`docker ps` ports)? Also check whether another proxy (Traefik, Caddy, nginx-proxy-manager, HAProxy) owns 80/443.
   - If ports 80/443 are owned by a DOCKER container (not the host nginx service), STOP and report the details. Do not install or reconfigure anything; I will decide.
   - Continue only if the host nginx systemd service owns 80/443.
3. Check free resources: `free -m`, `df -h /`, `nproc`. The build needs about 1.5 GB free RAM and 3 GB free disk. If less is available, STOP and report (a build could starve other systems).
4. After EVERY nginx change: `nginx -t` must pass before `systemctl reload nginx`. If it fails, immediately undo (remove the new symlink/file) and reload, then report.
5. AFTER finishing, repeat the checks from step 1 (`-after` files) and compare: every existing site must return the same HTTP status as before, every container must still be running with the same status, and nginx -T must differ only by the new nobleadmin.online files. Report the comparison. If anything differs, undo SHENERIO's nginx changes immediately and report.

Rollback (if ever needed): `rm -f /etc/nginx/sites-enabled/nobleadmin.online && nginx -t && systemctl reload nginx && systemctl disable --now shenerio-test-api`. This removes SHENERIO without touching anything else.

## FIXED VALUES

- Domain: nobleadmin.online (www.nobleadmin.online redirects to it). Public origin: https://nobleadmin.online
- DNS: both A records → 84.247.164.10, Cloudflare "DNS only"
- Repository (private): git@github.com:zoaibahmed/shenerio-london.git, branch main
- Database: MongoDB Atlas, database name shenerio_staging (already contains the two products)
- API: listens on 127.0.0.1 only, default port 4000 (use another free port if 4000 is taken — see step 6)
- Node.js: 24.x in /opt/node24 (private to SHENERIO)
- Tester (site-access) login user: shenerio

## OTHER RULES

- Do not enable live payments: never set STRIPE_LIVE_CHECKOUT_APPROVED, STRIPE_LIVE_REFUNDS_APPROVED or LOCAL_OWNER_PASSWORD_LOGIN to true, and never use NODE_ENV=production for this test store.
- Do not invent credentials for the owner account, Stripe, email or the tester password. Stop and ask me.
- Do not purchase anything and do not change DNS.
- If any existing nginx config already has server_name nobleadmin.online, STOP and report.

## STEPS

1. Do all PROTECT EXISTING SYSTEMS safety steps 1–3 and report the results to me. Wait for my "go" before step 2.
2. DNS: `dig +short nobleadmin.online` and `dig +short www.nobleadmin.online` must both print 84.247.164.10, equal to this server's public IPv4 (`curl -4 -s https://ifconfig.me`). If not, tell me and wait (do not continue to step 10).
3. Private Node.js 24 (does not touch the system Node.js):
   - Download the latest v24 Linux x64 tarball and its SHASUMS256.txt from https://nodejs.org/dist/latest-v24.x/, verify the checksum, extract to /opt/node24 (so /opt/node24/bin/node exists). `chmod -R a+rX /opt/node24`.
   - `/opt/node24/bin/node -v` must print v24.x. Do NOT add it to the global PATH or /usr/bin.
   - Packages: only if missing, `apt-get install -y git apache2-utils`. Certbot: if `certbot` already exists, use it as is (do not reinstall). If missing, `apt-get install -y certbot python3-certbot-nginx`.
4. Code access: `ssh-keygen -t ed25519 -f /root/.ssh/shenerio_deploy -N ""`. Show me ONLY the .pub key and wait until I confirm it is added to GitHub as a read-only deploy key. Then `GIT_SSH_COMMAND="ssh -i /root/.ssh/shenerio_deploy -o IdentitiesOnly=yes" git clone git@github.com:zoaibahmed/shenerio-london.git /opt/shenerio-src`. Report `git log --oneline -1`.
5. Build a release with the private Node 24 and low priority so other systems are not slowed:
   - `useradd --system --home /var/lib/shenerio --shell /usr/sbin/nologin shenerio || true`
   - `cd /opt/shenerio-src && RELEASE=test-$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)`
   - `PATH=/opt/node24/bin:$PATH nice -n 15 ionice -c3 bash deploy/production/build-release.sh "$RELEASE" /srv/shenerio/releases`
   - `ln -sfn /srv/shenerio/releases/$RELEASE /srv/shenerio/current`
   - It must end with "Release staged at ...". Ensure www-data can read /srv/shenerio/current/frontend (`chmod -R a+rX /srv/shenerio`).
6. Port: check `ss -ltnp | grep -E ':4000\b'`. If 4000 is free, use 4000. If taken, choose a free port between 4100 and 4199 and use it consistently in BOTH the env file (PORT=) and the nginx snippet (proxy_pass http://127.0.0.1:PORT). Report the port used.
7. API environment: `mkdir -p /etc/shenerio && cp deploy/vps/test-store.env.example /etc/shenerio/test-store.env && chown root:shenerio /etc/shenerio/test-store.env && chmod 640 /etc/shenerio/test-store.env`.
   - Set PORT (step 6), and FRONTEND_ORIGIN, API_PUBLIC_URL, STOREFRONT_URL all to exactly https://nobleadmin.online (no trailing slash).
   - Run `bash deploy/vps/generate-secrets.sh` and write its four lines into the file WITHOUT displaying them.
   - Leave MONGODB_URI and all SMTP_* for me: tell me to run `sudo nano /etc/shenerio/test-store.env` and fill them in myself (MongoDB URI must end in /shenerio_staging). Wait for my confirmation.
   - Then this must print nothing: `grep -E '^(FRONTEND_ORIGIN|API_PUBLIC_URL|STOREFRONT_URL|MONGODB_URI|JWT_SECRET|OTP_SECRET|GUEST_ORDER_SECRET|STRIPE_SETTINGS_ENCRYPTION_KEY|SMTP_HOST|SMTP_USER|SMTP_APP_PASSWORD|SMTP_FROM_EMAIL)=$' /etc/shenerio/test-store.env`
8. API service (new unit only):
   - `cp deploy/vps/shenerio-test-api.service /etc/systemd/system/shenerio-test-api.service`
   - Change its ExecStart to use the private Node: `ExecStart=/opt/node24/bin/node /srv/shenerio/current/backend/dist/main.js`
   - Add resource limits so it can never starve other systems: under [Service] add `MemoryMax=768M` and `CPUQuota=100%`.
   - `systemctl daemon-reload && systemctl enable --now shenerio-test-api` (daemon-reload does not restart other services).
   - `curl -s http://127.0.0.1:PORT/api/v1/health` must show "database":"connected" and "hostedTest":true. `ss -ltnp` must show 127.0.0.1:PORT only (not 0.0.0.0). On failure show `journalctl -u shenerio-test-api -n 50` and fix the setting, not the code.
9. Tester login: ask me to type the tester password myself into `htpasswd -c /etc/nginx/shenerio-testers.htpasswd shenerio` (new file; never overwrite an existing htpasswd file). Then `chown root:www-data /etc/nginx/shenerio-testers.htpasswd && chmod 640 /etc/nginx/shenerio-testers.htpasswd`.
10. nginx site (new files only; check none of these paths already exist first):
    - `cp deploy/vps/nginx-shenerio-api-proxy.conf /etc/nginx/snippets/shenerio-api-proxy.conf` (set the port from step 6)
    - `cp deploy/vps/nginx-nobleadmin.online.conf /etc/nginx/sites-available/nobleadmin.online`
    - If this nginx does not use sites-enabled (check nginx.conf includes), place the file in conf.d as nobleadmin.online.conf instead, and report.
    - `ln -s /etc/nginx/sites-available/nobleadmin.online /etc/nginx/sites-enabled/nobleadmin.online`
    - `nginx -t && systemctl reload nginx` (if nginx -t fails: remove the new file/symlink, reload, report)
    - `curl -s -H 'Host: nobleadmin.online' http://127.0.0.1/api/v1/health` returns the JSON health. Immediately re-check that the other sites still return their "before" status codes.
11. HTTPS: ask me for the email for certificate notices, then `certbot --nginx -d nobleadmin.online -d www.nobleadmin.online --redirect --agree-tos -m <email> --no-eff-email` (this edits only the nobleadmin.online server block). Then `nginx -t && systemctl reload nginx`. Confirm renewal exists: `systemctl list-timers | grep certbot` (or the snap timer). Re-check the other sites again.
12. Owner account: tell me to run these myself:
    cd /srv/shenerio/current/backend
    read -p "Owner email: " INITIAL_ADMIN_EMAIL; read -s -p "Owner password (16+ chars): " INITIAL_ADMIN_PASSWORD; echo
    export INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
    sudo --preserve-env=INITIAL_ADMIN_EMAIL,INITIAL_ADMIN_PASSWORD -u shenerio /opt/node24/bin/node --env-file=/etc/shenerio/test-store.env scripts/create-admin.cjs
    unset INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
13. Verify SHENERIO:
    - `curl -s -o /dev/null -w '%{http_code}\n' https://nobleadmin.online/` → 401
    - `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://www.nobleadmin.online/` → 301 to https://nobleadmin.online/
    - `curl -s https://nobleadmin.online/api/v1/health` → "database":"connected", "hostedTest":true
    - Ask me to run: `cd /opt/shenerio-src && SHENERIO_TEST_USER=shenerio SHENERIO_TEST_PASSWORD='<tester password>' /opt/node24/bin/node deploy/vps/smoke-test-store.mjs https://nobleadmin.online` → every line PASS
14. Do PROTECT EXISTING SYSTEMS safety step 5 (before/after comparison) and report it.

## REPORT BACK

- How nginx runs (host service or Docker), the existing sites and containers found
- OS, nginx version, the system Node version (unchanged) and /opt/node24 version, commit hash, release ID, API port
- Free RAM/disk before the build
- Health output and smoke-test PASS/FAIL lines
- `systemctl is-active shenerio-test-api nginx`
- The before/after comparison of every existing site, container and listening port (all must be unchanged)
- Anything skipped, any error, anything you need from me

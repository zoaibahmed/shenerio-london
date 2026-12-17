# Deploy SHENERIO on a VPS (test store first)

This guide puts the storefront, Admin and API on one VPS behind your domain, with Stripe **Test Mode only**.
A web server (Caddy, or the **nginx already on the server**) serves the website, provides HTTPS and forwards `/api/v1/*` to the API on `127.0.0.1:4000`. Use **step 7A (nginx)** if nginx is already installed and must stay, otherwise **step 7 (Caddy)**.
The test store is protected by a site-access login, so only your testers can open it. Live card charging stays off: the API refuses to start in test-store mode if any live approval is set.

> **Shared server?** If other websites, Docker containers or apps already run on the VPS, follow `deploy/vps/AGENT_PROMPT_nobleadmin.md` instead of the plain steps below. It takes a before/after snapshot, installs a private Node.js 24 in `/opt/node24` (the system Node.js is not touched), makes no firewall, Docker or package-upgrade changes, only adds new nginx files and reloads nginx (never restarts it), limits the API's memory and CPU, and includes a one-line rollback.

Tested target: Ubuntu 22.04/24.04, 1 GB RAM or more, root or sudo access. Commands are run as root unless shown otherwise.

## 1. Domain

Create a DNS **A record** that points your chosen host (for example `test.your-domain.com`) to the VPS IP address. If you use Cloudflare DNS, set it to **DNS only** (grey cloud) until Caddy has issued the certificate.

Open ports 80 and 443 in the VPS firewall. Do **not** open port 4000.

## 2. Install Node.js 24, Caddy and Git

If nginx is already installed and must stay, skip the four Caddy lines and install Certbot and the password tool instead: `apt-get install -y certbot python3-certbot-nginx apache2-utils`.

```bash
apt-get update && apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https
curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt-get install -y nodejs
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy
node -v   # must print v24.x
```

## 3. Get the code

The repository is private: https://github.com/zoaibahmed/shenerio-london. Use a read-only **deploy key**. On the VPS:

```bash
ssh-keygen -t ed25519 -f /root/.ssh/shenerio_deploy -N ""
cat /root/.ssh/shenerio_deploy.pub
```

Add that public key in GitHub → `shenerio-london` → Settings → Deploy keys (leave *Allow write access* unticked). Then:

```bash
GIT_SSH_COMMAND="ssh -i /root/.ssh/shenerio_deploy" git clone git@github.com:zoaibahmed/shenerio-london.git /opt/shenerio-src
```

## 4. Build a release

```bash
useradd --system --home /var/lib/shenerio --shell /usr/sbin/nologin shenerio || true
cd /opt/shenerio-src
RELEASE=test-$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)
bash deploy/production/build-release.sh "$RELEASE" /srv/shenerio/releases
ln -sfn /srv/shenerio/releases/$RELEASE /srv/shenerio/current
```

The release contains the built storefront (`frontend/`) and the API (`backend/`), and no secrets.

## 5. API environment

```bash
mkdir -p /etc/shenerio
cp deploy/vps/test-store.env.example /etc/shenerio/test-store.env
bash deploy/vps/generate-secrets.sh      # paste its four lines into the file
nano /etc/shenerio/test-store.env
chown root:shenerio /etc/shenerio/test-store.env && chmod 640 /etc/shenerio/test-store.env
```

Fill in:

- `FRONTEND_ORIGIN`, `API_PUBLIC_URL` and `STOREFRONT_URL`: all exactly `https://test.your-domain.com`, with no trailing slash.
- `MONGODB_URI`: your Atlas connection string with the database path `/shenerio_staging`. The `shenerio_staging` database already contains the two LUMICLEAR products (£24.90 serum, £29.90 cream, stock 0). Atlas Network Access already allows `0.0.0.0/0`; you can narrow it to the VPS IP later.
- The `SMTP_*` values: the mailbox that sends account verification and staff sign-in codes.

## 6. Start the API

```bash
cp deploy/vps/shenerio-test-api.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now shenerio-test-api
systemctl status shenerio-test-api --no-pager
curl -s http://127.0.0.1:4000/api/v1/health
```

The expected health response is `{"status":"ok","database":"connected","isolatedTest":true,"clientReview":false,"hostedTest":true}`.

If the API refuses to start, `journalctl -u shenerio-test-api -n 50` shows which setting is wrong. The safety checks name the problem, for example mismatched origins, the wrong database or a live approval being set.

## 7. Website and HTTPS (Caddy)

```bash
caddy hash-password          # type the tester password; copy the hash
cat > /etc/caddy/shenerio.env <<'EOF'
SHENERIO_SITE_HOST=test.your-domain.com
SHENERIO_TEST_USER=shenerio
SHENERIO_TEST_PASSWORD_HASH=PASTE_HASH_HERE
EOF
chmod 640 /etc/caddy/shenerio.env && chown root:caddy /etc/caddy/shenerio.env
cp deploy/vps/Caddyfile.test-store /etc/caddy/Caddyfile
mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/caddy/shenerio.env\n' > /etc/systemd/system/caddy.service.d/shenerio.conf
systemctl daemon-reload && systemctl restart caddy
```

## 7A. Website and HTTPS with the existing nginx (instead of step 7)

This adds one site to nginx; other sites on the server are not changed. The example uses `nobleadmin.online`; for another domain, replace it in the config file.

```bash
cd /opt/shenerio-src
htpasswd -c /etc/nginx/shenerio-testers.htpasswd shenerio      # type the tester password
chown root:www-data /etc/nginx/shenerio-testers.htpasswd && chmod 640 /etc/nginx/shenerio-testers.htpasswd
cp deploy/vps/nginx-shenerio-api-proxy.conf /etc/nginx/snippets/shenerio-api-proxy.conf
cp deploy/vps/nginx-nobleadmin.online.conf /etc/nginx/sites-available/nobleadmin.online
grep -rl "nobleadmin.online" /etc/nginx/sites-enabled/ || true   # must list nothing yet (no other config for this domain)
ln -s /etc/nginx/sites-available/nobleadmin.online /etc/nginx/sites-enabled/nobleadmin.online
nginx -t && systemctl reload nginx
certbot --nginx -d nobleadmin.online -d www.nobleadmin.online --redirect --agree-tos -m OWNER_EMAIL --no-eff-email
nginx -t && systemctl reload nginx
```

Certbot needs the domain to point straight at the server (Cloudflare **DNS only**, grey cloud) and port 80 open. It renews the certificate automatically (`systemctl list-timers | grep certbot`). If `nginx -t` fails at any point, remove the symlink and reload so the other sites keep working: `rm /etc/nginx/sites-enabled/nobleadmin.online && systemctl reload nginx`.

## 8. Owner account

```bash
cd /srv/shenerio/current/backend
read -p "Owner email: " INITIAL_ADMIN_EMAIL; read -s -p "Owner password (16+ chars): " INITIAL_ADMIN_PASSWORD; echo
export INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
sudo --preserve-env=INITIAL_ADMIN_EMAIL,INITIAL_ADMIN_PASSWORD -u shenerio \
  node --env-file=/etc/shenerio/test-store.env scripts/create-admin.cjs
unset INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
```

Sign in at `https://test.your-domain.com/#/admin`. You enter the tester login first, then the owner account. Staff sign-in codes are sent by email.

## 9. Stripe Test Mode

1. Open Admin → **Payment Setup** → Test. Enter the **Test** publishable key and **Test** secret key (`pk_test_…` / `sk_test_…`). Never use Live keys here.
2. In the Stripe Dashboard (Test mode) → Developers → Webhooks → *Add endpoint*:
   - URL: `https://test.your-domain.com/api/v1/payment-events/GB/stripe/test`
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated` and `charge.dispute.closed`
3. Copy the endpoint's signing secret (`whsec_…`) into Payment Setup.
4. In Admin → Products, receive some test stock. Then place an order using Stripe's test card `4242 4242 4242 4242` (any future date, any CVC).

## 10. Check the deployment

From any computer:

```bash
SHENERIO_TEST_USER=shenerio SHENERIO_TEST_PASSWORD='the tester password' node deploy/vps/smoke-test-store.mjs https://test.your-domain.com
```

Every line should start with `PASS`.

## Updating and rolling back

```bash
cd /opt/shenerio-src && GIT_SSH_COMMAND="ssh -i /root/.ssh/shenerio_deploy" git pull
RELEASE=test-$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)
bash deploy/production/build-release.sh "$RELEASE" /srv/shenerio/releases
ln -sfn /srv/shenerio/releases/$RELEASE /srv/shenerio/current && systemctl restart shenerio-test-api
```

To roll back, point `/srv/shenerio/current` at the previous folder in `/srv/shenerio/releases/` and restart the API.

## Moving to real selling later

Real selling uses `deploy/production/` (`production.env.example`, `Caddyfile`, `shenerio-api.service`) with a **separate** `shenerio_production` database, SHENERIO's own Stripe account and the owner approvals described in `docs/implementation/SHENERIO_UK_BANGLADESH_LIVE_LAUNCH.md`. Do not reuse the test-store database or Test keys for production.

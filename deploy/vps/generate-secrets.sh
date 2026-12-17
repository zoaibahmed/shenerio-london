#!/usr/bin/env bash
# Prints fresh, distinct secrets for the SHENERIO API environment file. Run on the server and paste
# the lines into /etc/shenerio/test-store.env (or production.env). Nothing is written to disk.
set -euo pipefail
rand() { openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-64; }
echo "JWT_SECRET=$(rand)"
echo "OTP_SECRET=$(rand)"
echo "GUEST_ORDER_SECRET=$(rand)"
echo "STRIPE_SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)"

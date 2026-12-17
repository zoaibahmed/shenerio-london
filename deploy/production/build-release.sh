#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || ! "$1" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{5,79}$ || "$2" != /* ]]; then
  echo "Usage: bash deploy/production/build-release.sh RELEASE_ID /absolute/release-directory" >&2
  exit 2
fi
if [[ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]]; then
  echo "Build with Node.js 24." >&2
  exit 2
fi

release_id="$1"
releases="$2"
cd "$(dirname "$0")/../.."
mkdir -p "$releases"
target="$releases/$release_id"
if [[ -e "$target" || -L "$target" ]]; then
  echo "The release directory already exists." >&2
  exit 2
fi

# Build in a clean working checkout or CI. The artifact contains no runtime secrets.
(
  cd backend
  npm ci --include=dev
  npm run build
)
(
  cd app
  npm ci --include=dev
  VITE_API_URL=/api/v1 VITE_COOKIE_SESSIONS=true VITE_CONTACT_ENDPOINT=/api/v1/contact VITE_CHAT_ENDPOINT=/api/v1/chat VITE_CLIENT_REVIEW=0 npm run build
  if grep -rEl "localhost:4000|Program Files/Git|sk_(live|test)_[A-Za-z0-9]{10}|whsec_[A-Za-z0-9]{10}|mongodb(\+srv)?://" dist; then
    echo "Refusing to stage: the storefront bundle contains a local API address or secret material." >&2
    exit 1
  fi
)

build_dir="$(mktemp -d "$releases/.building-$release_id.XXXXXXXX")"
mkdir "$build_dir/backend" "$build_dir/frontend"
cp -a backend/dist backend/package.json backend/package-lock.json backend/scripts "$build_dir/backend/"
cp -a app/dist/. "$build_dir/frontend/"
npm ci --prefix "$build_dir/backend" --omit=dev
printf '%s\n' "$release_id" > "$build_dir/RELEASE_ID"
chmod 755 "$build_dir"
mv -T "$build_dir" "$target"
printf 'Release staged at %s\n' "$target"

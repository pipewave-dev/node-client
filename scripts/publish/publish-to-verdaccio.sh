#!/usr/bin/env bash
# Publishes @pipewave/{core,react,vanilla,vue} to the local Verdaccio
# registry via docker-compose.publish.yml.
#
# The registry is served over HTTPS by a local Caddy instance (Caddy's
# internal "local" CA issues the cert), NOT mkcert. We mount Caddy's root
# CA so Node/pnpm trust the chain.
#
# Env overrides:
#   VERDACCIO_REGISTRY_URL  default: https://verdaccio.localsvc.dev.example.com
#   NPMRC_SOURCE            default: $HOME/.npmrc
#   REGISTRY_CA_FILE        default: Caddy local root.crt (see resolution below)
#                           (legacy alias: MKCERT_CAROOT_FILE)
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

REGISTRY_URL="${VERDACCIO_REGISTRY_URL:-https://verdaccio.localsvc.dev.example.com}"
REGISTRY_HOST="${REGISTRY_URL#http://}"
REGISTRY_HOST="${REGISTRY_HOST#https://}"
REGISTRY_HOST="${REGISTRY_HOST%%/*}"

NPMRC_SOURCE="${NPMRC_SOURCE:-$HOME/.npmrc}"
if [ ! -f "$NPMRC_SOURCE" ]; then
  echo "error: $NPMRC_SOURCE not found; set NPMRC_SOURCE to point at the right file" >&2
  exit 1
fi

# Pull whatever auth line(s) the host already has for this registry
# (_authToken or _auth, quoted or not) instead of guessing the key format.
AUTH_LINES="$(grep -F "$REGISTRY_HOST" "$NPMRC_SOURCE" || true)"
if [ -z "$AUTH_LINES" ]; then
  echo "error: no entry for '$REGISTRY_HOST' found in $NPMRC_SOURCE" >&2
  echo "hint: run 'npm login --registry=$REGISTRY_URL/' once, then retry." >&2
  exit 1
fi

# Resolve the CA that issued the registry's TLS cert. The serving Caddy keeps
# its root at $(caddy environ | CADDY_DATA)/pki/authorities/local/root.crt;
# on this setup that is the Homebrew data dir. Try the common locations, in
# order, and let REGISTRY_CA_FILE (or legacy MKCERT_CAROOT_FILE) override.
CA_CANDIDATES=(
  "/opt/homebrew/var/lib/caddy/pki/authorities/local/root.crt"
  "/usr/local/var/lib/caddy/pki/authorities/local/root.crt"
  "$HOME/Library/Application Support/Caddy/pki/authorities/local/root.crt"
  "$HOME/.local/share/caddy/pki/authorities/local/root.crt"
)
REGISTRY_CA_FILE="${REGISTRY_CA_FILE:-${MKCERT_CAROOT_FILE:-}}"
if [ -z "$REGISTRY_CA_FILE" ]; then
  for c in "${CA_CANDIDATES[@]}"; do
    if [ -f "$c" ]; then REGISTRY_CA_FILE="$c"; break; fi
  done
fi
if [ -z "$REGISTRY_CA_FILE" ] || [ ! -f "$REGISTRY_CA_FILE" ]; then
  echo "error: registry root CA not found (looked for Caddy local root.crt)." >&2
  echo "hint: set REGISTRY_CA_FILE to the CA that issued the cert for $REGISTRY_HOST." >&2
  echo "      find it with: openssl s_client -connect $REGISTRY_HOST:443 -showcerts" >&2
  exit 1
fi

# Fail fast if the resolved CA does not actually verify the registry's cert,
# rather than letting the container get an opaque UNABLE_TO_GET_ISSUER_CERT.
if command -v openssl >/dev/null 2>&1; then
  if ! echo | openssl s_client -connect "$REGISTRY_HOST:443" -servername "$REGISTRY_HOST" \
        -CAfile "$REGISTRY_CA_FILE" 2>/dev/null | grep -q "Verify return code: 0 (ok)"; then
    echo "warning: '$REGISTRY_CA_FILE' does not verify $REGISTRY_HOST's TLS chain." >&2
    echo "         publish will likely fail with UNABLE_TO_GET_ISSUER_CERT_LOCALLY." >&2
    echo "         set REGISTRY_CA_FILE to the correct CA and retry." >&2
  fi
fi

# Ensure the token-bearing local .npmrc is removed even on Ctrl-C / error
# between here and the explicit cleanup at the end.
trap 'rm -f .npmrc.verdaccio.local' EXIT

{
  echo "@pipewave:registry=${REGISTRY_URL}/"
  echo "always-auth=true"
  echo "$AUTH_LINES"
} > .npmrc.verdaccio.local

export VERDACCIO_REGISTRY_URL="$REGISTRY_URL"
export VERDACCIO_REGISTRY_HOST="$REGISTRY_HOST"
export REGISTRY_CA_FILE

echo "Publishing to $REGISTRY_URL (host mapped via extra_hosts -> host-gateway)"

# `set -e` would abort the script the moment compose exits non-zero, skipping
# the cleanup below and leaving the token-bearing .npmrc.verdaccio.local on
# disk. Capture the status without letting -e fire, then always clean up.
status=0
docker compose -f docker-compose.publish.yml up --build --abort-on-container-exit --exit-code-from publish || status=$?
docker compose -f docker-compose.publish.yml down --remove-orphans
rm -f .npmrc.verdaccio.local
exit "$status"

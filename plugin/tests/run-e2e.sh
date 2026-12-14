#!/usr/bin/env bash
# Starts the CODSure service locally (wrangler dev, local D1) and a stand-in store, then runs the round-trip test.
set -euo pipefail
export WRANGLER_SEND_METRICS=false
HERE="$(cd "$(dirname "$0")/.." && pwd)"
WORKER="$HERE/../worker"
export CODSURE_STATE="$(mktemp -d)/state.json"
export CODSURE_API_URL="http://127.0.0.1:8787"
export CODSURE_SITE_URL="http://127.0.0.1:8099"
(cd "$WORKER" && npx wrangler d1 migrations apply codsure --local >/dev/null && npx wrangler dev --port 8787 --ip 127.0.0.1 >/tmp/codsure-wrangler.log 2>&1) &
WPID=$!
php -S 127.0.0.1:8099 "$HERE/tests/store-server.php" >/tmp/codsure-store.log 2>&1 &
SPID=$!
trap 'kill $WPID $SPID 2>/dev/null || true; pkill -f "wrangler dev --port 8787" 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -s --noproxy '*' "$CODSURE_API_URL/health" >/dev/null && break; sleep 1; done
"$HERE/vendor/bin/phpunit" --testsuite e2e

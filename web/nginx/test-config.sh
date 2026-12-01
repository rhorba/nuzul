#!/bin/sh
# Checks 40-nuzul-config.sh without Docker: the CSP it writes and the inputs it must refuse.
# Run from anywhere: sh web/nginx/test-config.sh
set -u

SCRIPT="$(dirname "$0")/40-nuzul-config.sh"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
FAILED=0

# run ISSUER API -> exit status of the config script, output files in $OUT
run() {
  rm -f "$OUT"/*
  NUZUL_CONFIG_DIR="$OUT" WEB_OIDC_ISSUER="$1" WEB_OIDC_CLIENT_ID=nuzul-web WEB_API_BASE_URL="$2" \
    sh "$SCRIPT" >/dev/null 2>&1
}

fail() {
  echo "FAIL: $*"
  FAILED=1
}

expect_csp() {
  grep -qF -- "$1" "$OUT/csp.conf" || fail "CSP lacks: $1"
}

# Local defaults
if run "http://localhost:8180/realms/nuzul" "/api"; then
  expect_csp "add_header Content-Security-Policy \"default-src 'self'; script-src 'self';"
  expect_csp "connect-src 'self' http://localhost:8180;"
  expect_csp "frame-src 'self' http://localhost:8180;"
  expect_csp "frame-ancestors 'self';"
  expect_csp "object-src 'none';"
  expect_csp "base-uri 'self';"
  expect_csp "form-action 'self' http://localhost:8180\" always;"
  grep -qF '{"oidcIssuer":"http://localhost:8180/realms/nuzul","oidcClientId":"nuzul-web","apiBaseUrl":"/api"}' \
    "$OUT/config.json" || fail "config.json content"
else
  fail "valid local config was refused"
fi

# Absolute API with a port on the issuer
if run "https://auth.nuzul.ma:8443/realms/nuzul" "https://api.nuzul.ma/v1"; then
  expect_csp "connect-src 'self' https://auth.nuzul.ma:8443 https://api.nuzul.ma;"
  expect_csp "frame-src 'self' https://auth.nuzul.ma:8443;"
else
  fail "valid absolute config was refused"
fi

# Hostile or malformed values must stop the container
NL='
'
for pair in \
  "http://kc/realms/x; script-src *|/api" \
  "http://kc/realms/x|/api path" \
  "http://kc/realms/x\"|/api" \
  "http://kc/realms/x\\|/api" \
  "http://evil@kc/realms|/api" \
  "ftp://kc/realms|/api" \
  "http://*.kc/realms|/api" \
  "kc/realms|/api" \
  "http://kc/realms|https://api.x;y" \
  "http://kc/realms|https://user@api.x/" \
  "http://kc/realms${NL}add_header X 1|/api" \
  "http://kc/realms|/api${NL}x"; do
  issuer=${pair%%|*}
  api=${pair#*|}
  if run "$issuer" "$api"; then
    fail "accepted issuer=[$issuer] api=[$api]"
  fi
done

if [ "$FAILED" -eq 0 ]; then
  echo "test-config.sh: all checks passed"
fi
exit "$FAILED"

#!/bin/sh
# Checks 40-nuzul-config.sh without Docker: the CSP it writes and the inputs it must refuse.
# Run from anywhere: sh web/nginx/test-config.sh
set -u

SCRIPT="$(dirname "$0")/40-nuzul-config.sh"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
FAILED=0

# run ISSUER API [PHOTO_ORIGIN [UPLOAD_ORIGIN [LICENSE]]] -> exit status of the config script, output files in $OUT.
# A photo origin, upload origin or license not given is left unset (not empty) in the script's environment.
run() {
  rm -f "$OUT"/*
  env -u WEB_PHOTO_ORIGIN -u WEB_UPLOAD_ORIGIN -u WEB_PRIMEUI_LICENSE \
    ${3+"WEB_PHOTO_ORIGIN=$3"} ${4+"WEB_UPLOAD_ORIGIN=$4"} ${5+"WEB_PRIMEUI_LICENSE=$5"} \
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

NL='
'

# Local defaults
if run "http://localhost:8180/realms/nuzul" "/api"; then
  expect_csp "add_header Content-Security-Policy \"default-src 'self'; script-src 'self';"
  expect_csp "connect-src 'self' http://localhost:8180;"
  expect_csp "img-src 'self' data:; font-src 'self';"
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

# Photo origins (local MinIO serves and takes uploads on one origin): img-src and connect-src gain it
if run "http://localhost:8180/realms/nuzul" "/api" "http://localhost:9000" "http://localhost:9000"; then
  expect_csp "img-src 'self' data: http://localhost:9000; font-src 'self';"
  expect_csp "connect-src 'self' http://localhost:8180 http://localhost:9000;"
  expect_csp "frame-src 'self' http://localhost:8180;"
else
  fail "valid local photo origins were refused"
fi

# Production-like: CloudFront for images (a trailing path is cut to the origin), the S3 endpoint for uploads
if run "https://auth.nuzul.ma/realms/nuzul" "https://api.nuzul.ma/v1" "https://d1234.cloudfront.net/" \
  "https://nuzul-photos.s3.eu-west-3.amazonaws.com"; then
  expect_csp "img-src 'self' data: https://d1234.cloudfront.net; font-src 'self';"
  expect_csp "connect-src 'self' https://auth.nuzul.ma https://api.nuzul.ma https://nuzul-photos.s3.eu-west-3.amazonaws.com;"
else
  fail "valid production photo origins were refused"
fi

# Empty counts as unset: the CSP is the same as without them
if run "http://localhost:8180/realms/nuzul" "/api" "" ""; then
  expect_csp "img-src 'self' data:; font-src 'self';"
  expect_csp "connect-src 'self' http://localhost:8180;"
else
  fail "empty photo origins were refused"
fi

# PrimeUI license key: in config.json when set, no trace of it when empty
if run "http://localhost:8180/realms/nuzul" "/api" "" "" "abc.DEF-1_2="; then
  grep -qF '"apiBaseUrl":"/api","primeuiLicense":"abc.DEF-1_2="}' "$OUT/config.json" || fail "config.json lacks the license"
else
  fail "valid license was refused"
fi
if run "http://localhost:8180/realms/nuzul" "/api" "" "" ""; then
  grep -qF '"apiBaseUrl":"/api"}' "$OUT/config.json" || fail "config.json with an empty license"
else
  fail "empty license was refused"
fi
for license in 'a"b' 'a\b' 'a b' "a${NL}b"; do
  if run "http://kc/realms" "/api" "" "" "$license"; then
    fail "accepted WEB_PRIMEUI_LICENSE=[$license]"
  fi
done

# Hostile or malformed values must stop the container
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

for origin in \
  "https://cdn.x; script-src *" \
  "https://cdn.x 'unsafe-inline'" \
  "https://cdn.x\"" \
  "ftp://cdn.x" \
  "https://*.cdn.x" \
  "https://user@cdn.x" \
  "cdn.x" \
  "https://cdn.x${NL}add_header X 1"; do
  if run "http://kc/realms" "/api" "$origin"; then
    fail "accepted WEB_PHOTO_ORIGIN=[$origin]"
  fi
  if run "http://kc/realms" "/api" "http://localhost:9000" "$origin"; then
    fail "accepted WEB_UPLOAD_ORIGIN=[$origin]"
  fi
done

if [ "$FAILED" -eq 0 ]; then
  echo "test-config.sh: all checks passed"
fi
exit "$FAILED"

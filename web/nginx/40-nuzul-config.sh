#!/bin/sh
# Writes /config.json for the SPA from WEB_* env vars. Exits non-zero (container does not start) when one is missing
# or holds a character that would break the JSON; the SPA validates the values themselves at startup.
set -eu

: "${WEB_OIDC_ISSUER:?WEB_OIDC_ISSUER is required}"
: "${WEB_OIDC_CLIENT_ID:?WEB_OIDC_CLIENT_ID is required}"
: "${WEB_API_BASE_URL:?WEB_API_BASE_URL is required}"

for name in WEB_OIDC_ISSUER WEB_OIDC_CLIENT_ID WEB_API_BASE_URL; do
  eval "value=\${$name}"
  if printf '%s' "$value" | grep -q '[[:cntrl:]"\]'; then
    echo "40-nuzul-config.sh: $name contains a quote, backslash or control character" >&2
    exit 1
  fi
done

printf '{"oidcIssuer":"%s","oidcClientId":"%s","apiBaseUrl":"%s"}\n' \
  "$WEB_OIDC_ISSUER" "$WEB_OIDC_CLIENT_ID" "$WEB_API_BASE_URL" > /usr/share/nginx/config/config.json
echo "40-nuzul-config.sh: wrote /usr/share/nginx/config/config.json"

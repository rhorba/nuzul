#!/bin/sh
# Writes /config.json for the SPA and the Content-Security-Policy snippet from WEB_* env vars. Exits non-zero
# (container does not start) when one is missing or holds a character that would break the JSON or the nginx
# header; the SPA validates the values themselves at startup.
#
# Optional (story 5.3, hotel photos), each one http(s) origin; a URL with a path is cut to its origin. Unset or
# empty: left out, and the CSP is as without photos (photo images and uploads are then blocked by it).
#   WEB_PHOTO_ORIGIN   where photos are served from, added to img-src (CloudFront; MinIO http://localhost:9000 locally)
#   WEB_UPLOAD_ORIGIN  where the browser PUTs uploads (the presigned URLs' S3 endpoint), added to connect-src
#
# Optional (story 6.6): WEB_PRIMEUI_LICENSE, the PrimeUI license key, added to config.json (so it is public). Unset or
# empty: left out, and PrimeNG shows its license badge.
set -eu

: "${WEB_OIDC_ISSUER:?WEB_OIDC_ISSUER is required}"
: "${WEB_OIDC_CLIENT_ID:?WEB_OIDC_CLIENT_ID is required}"
: "${WEB_API_BASE_URL:?WEB_API_BASE_URL is required}"

# Overridable so test-config.sh can run this script outside the image
CONFIG_DIR=${NUZUL_CONFIG_DIR:-/usr/share/nginx/config}
NEWLINE='
'

WEB_PHOTO_ORIGIN=${WEB_PHOTO_ORIGIN:-}
WEB_UPLOAD_ORIGIN=${WEB_UPLOAD_ORIGIN:-}
WEB_PRIMEUI_LICENSE=${WEB_PRIMEUI_LICENSE:-}

for name in WEB_OIDC_ISSUER WEB_OIDC_CLIENT_ID WEB_API_BASE_URL WEB_PHOTO_ORIGIN WEB_UPLOAD_ORIGIN WEB_PRIMEUI_LICENSE; do
  eval "value=\${$name}"
  # grep reads line by line, so an embedded newline would split the value and slip past it
  case "$value" in
    *"$NEWLINE"*)
      echo "40-nuzul-config.sh: $name contains a newline" >&2
      exit 1
      ;;
  esac
  if printf '%s' "$value" | grep -q '[[:cntrl:][:space:]";\]'; then
    echo "40-nuzul-config.sh: $name contains a quote, backslash, semicolon, space or control character" >&2
    exit 1
  fi
done

# scheme://host[:port] of an http(s) URL, nothing else (no user info, path, query or wildcard); empty if not one
origin_of() {
  printf '%s' "$1" | sed -n -E 's#^(https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?)([/?#].*)?$#\1#p'
}

ISSUER_ORIGIN=$(origin_of "$WEB_OIDC_ISSUER")
if [ -z "$ISSUER_ORIGIN" ]; then
  echo "40-nuzul-config.sh: WEB_OIDC_ISSUER must be an http(s) URL with a plain host" >&2
  exit 1
fi

# A relative API base (/api) is covered by 'self'; an absolute one adds its origin to connect-src
API_ORIGIN=""
case "$WEB_API_BASE_URL" in
  http://* | https://*)
    API_ORIGIN=$(origin_of "$WEB_API_BASE_URL")
    if [ -z "$API_ORIGIN" ]; then
      echo "40-nuzul-config.sh: WEB_API_BASE_URL must be a path or an http(s) URL with a plain host" >&2
      exit 1
    fi
    API_ORIGIN=" $API_ORIGIN"
    ;;
esac

# Optional photo origins: one origin each, refused like the issuer when not an http(s) URL with a plain host
optional_origin() {
  [ -n "$2" ] || return 0
  origin=$(origin_of "$2")
  if [ -z "$origin" ]; then
    echo "40-nuzul-config.sh: $1 must be an http(s) URL with a plain host" >&2
    return 1
  fi
  printf ' %s' "$origin"
}
PHOTO_ORIGIN=$(optional_origin WEB_PHOTO_ORIGIN "$WEB_PHOTO_ORIGIN")
UPLOAD_ORIGIN=$(optional_origin WEB_UPLOAD_ORIGIN "$WEB_UPLOAD_ORIGIN")

printf '{"oidcIssuer":"%s","oidcClientId":"%s","apiBaseUrl":"%s"%s}\n' \
  "$WEB_OIDC_ISSUER" "$WEB_OIDC_CLIENT_ID" "$WEB_API_BASE_URL" \
  "${WEB_PRIMEUI_LICENSE:+,\"primeuiLicense\":\"$WEB_PRIMEUI_LICENSE\"}" > "$CONFIG_DIR/config.json"
echo "40-nuzul-config.sh: wrote $CONFIG_DIR/config.json"

# style-src needs 'unsafe-inline': PrimeNG injects its theme as <style> at runtime. frame-src: the silent
# prompt=none check runs Keycloak in a hidden iframe, which Keycloak redirects back to our own silent-renew.html;
# browsers re-check frame-src on that redirect, so 'self' is required too.
CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:$PHOTO_ORIGIN; font-src 'self'"
CSP="$CSP; connect-src 'self' $ISSUER_ORIGIN$API_ORIGIN$UPLOAD_ORIGIN; frame-src 'self' $ISSUER_ORIGIN; frame-ancestors 'self'"
CSP="$CSP; object-src 'none'; base-uri 'self'; form-action 'self' $ISSUER_ORIGIN"
printf 'add_header Content-Security-Policy "%s" always;\n' "$CSP" > "$CONFIG_DIR/csp.conf"
echo "40-nuzul-config.sh: wrote $CONFIG_DIR/csp.conf"

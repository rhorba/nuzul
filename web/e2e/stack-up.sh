#!/usr/bin/env bash
# Starts what the Playwright specs run against, on top of the compose stack (docker compose up -d, already healthy):
#   - the production web image (web/Dockerfile) behind an e2e-only nginx proxy on http://localhost:4200 that also
#     sends /api/ to the API (one origin, like the production ingress: see proxy.conf)
#   - the API from its jar on http://localhost:8080, with a 1-minute hold and a 5-second expiry job
# and waits until both answer. Stop them with stack-down.sh. Works in Git Bash on Windows and on Linux (CI).
#
# Env (all optional):
#   E2E_SKIP_WEB_BUILD=1   reuse the existing nuzul-web:e2e image
#   E2E_SKIP_API_BUILD=1   reuse the existing api/target/nuzul-api-*.jar
#   E2E_OIDC_ISSUER        default http://localhost:8180/realms/nuzul
#   E2E_API_URL            default http://localhost:8080 (port must be 8080: the API and proxy.conf use it)
#   E2E_BASE_URL           default http://localhost:4200 (port must be 4200: the only redirect URI the realm allows)
#   WEB_PRIMEUI_LICENSE    PrimeUI license key for the web image; default: the value in the repository's .env, if any
set -euo pipefail
trap '[ $? -eq 0 ] || echo "[stack-up] failed: run bash $(dirname "$0")/stack-down.sh to clean up what started" >&2' EXIT

E2E_DIR=$(cd "$(dirname "$0")" && pwd)
WEB_DIR=$(cd "$E2E_DIR/.." && pwd)
API_DIR=$(cd "$WEB_DIR/../api" && pwd)
STATE_DIR="$E2E_DIR/.stack"
mkdir -p "$STATE_DIR"

WEB_IMAGE=nuzul-web:e2e
WEB_CONTAINER=nuzul-web-e2e
PROXY_CONTAINER=nuzul-proxy-e2e
PROXY_IMAGE=nginx:1.29-alpine
NETWORK=nuzul-e2e
OIDC_ISSUER=${E2E_OIDC_ISSUER:-http://localhost:8180/realms/nuzul}
API_URL=${E2E_API_URL:-http://localhost:8080}
BASE_URL=${E2E_BASE_URL:-http://localhost:4200}

log() { printf '[stack-up] %s\n' "$*"; }

# wait_for <what> <url> <seconds> [body-pattern]
wait_for() {
  local what=$1 url=$2 seconds=$3 pattern=${4:-}
  local deadline=$((SECONDS + seconds))
  until body=$(curl -fsS --max-time 3 "$url" 2>/dev/null) && { [ -z "$pattern" ] || grep -q "$pattern" <<<"$body"; }; do
    if [ $SECONDS -ge $deadline ]; then
      log "$what not ready after ${seconds}s ($url)"
      return 1
    fi
    sleep 2
  done
  log "$what ready ($url)"
}

port_busy() { curl -s --max-time 2 -o /dev/null "http://localhost:$1/" ; }

# api_up: health UP, or fail fast (with the log tail) as soon as the API process has exited
api_up() {
  local pid=$1 deadline=$((SECONDS + 180))
  until curl -fsS --max-time 3 "$API_URL/actuator/health" 2>/dev/null | grep -q '"UP"'; do
    if ! kill -0 "$pid" 2>/dev/null; then
      log "API exited during startup; last log lines:"
      tail -n 40 "$STATE_DIR/api.log" || true
      return 1
    fi
    if [ $SECONDS -ge $deadline ]; then
      log "API not ready after 180s ($API_URL/actuator/health); last log lines:"
      tail -n 40 "$STATE_DIR/api.log" || true
      return 1
    fi
    sleep 2
  done
  log "API ready ($API_URL/actuator/health)"
}

# --- preflight: nothing of ours or anyone else's in the way (checked before anything is torn down) ---
if [ -f "$STATE_DIR/api.pid" ] && kill -0 "$(cat "$STATE_DIR/api.pid")" 2>/dev/null; then
  log "API already running (pid $(cat "$STATE_DIR/api.pid")); run stack-down.sh first"
  exit 1
fi
if port_busy 8080; then
  log "something already listens on :8080; stop it first"
  exit 1
fi
if port_busy 4200 && [ -z "$(docker ps -q --filter "name=^${PROXY_CONTAINER}$")" ]; then
  log "something other than $PROXY_CONTAINER listens on :4200 (ng serve?); stop it first"
  exit 1
fi

# --- compose dependencies (not started here: see README) ---
wait_for "Keycloak realm" "$OIDC_ISSUER/.well-known/openid-configuration" 60 '"issuer"'

# --- API jar: built first, so a failed build leaves nothing running ---
if [ "${E2E_SKIP_API_BUILD:-}" != "1" ]; then
  log "packaging the API (tests skipped)"
  (cd "$API_DIR" && ./mvnw -q -B package -DskipTests -Dspotless.check.skip=true -Djacoco.skip=true)
fi
# Newest matching jar (an older version may still sit in target/)
JAR=$(ls -t "$API_DIR"/target/nuzul-api-*.jar 2>/dev/null | grep -v -- '-plain\.jar$' | head -n 1 || true)
if [ -z "$JAR" ]; then
  log "no API jar in $API_DIR/target"
  exit 1
fi

# --- web: production nginx image ---
if [ "${E2E_SKIP_WEB_BUILD:-}" != "1" ]; then
  log "building $WEB_IMAGE"
  docker build -t "$WEB_IMAGE" "$WEB_DIR"
fi
# License key: only this line of .env is read, and only its presence is logged
if [ -z "${WEB_PRIMEUI_LICENSE:-}" ] && [ -f "$WEB_DIR/../.env" ]; then
  WEB_PRIMEUI_LICENSE=$(sed -n 's/^WEB_PRIMEUI_LICENSE=//p' "$WEB_DIR/../.env" | tail -n 1 | tr -d "\r\"'")
fi
export WEB_PRIMEUI_LICENSE=${WEB_PRIMEUI_LICENSE:-}
log "PrimeUI license key: $([ -n "$WEB_PRIMEUI_LICENSE" ] && echo set || echo 'not set (license badge shows)')"
docker rm -f "$PROXY_CONTAINER" "$WEB_CONTAINER" >/dev/null 2>&1 || true
docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null
# Relative API base, as behind the production ingress: the API sends no CORS headers (same origin only, security doc
# §6), so an absolute http://localhost:8080/api would be blocked by the browser. MSYS_NO_PATHCONV: Git Bash would
# otherwise rewrite /api into a Windows path.
MSYS_NO_PATHCONV=1 docker run -d --name "$WEB_CONTAINER" --network "$NETWORK" \
  -e WEB_OIDC_ISSUER="$OIDC_ISSUER" \
  -e WEB_OIDC_CLIENT_ID=nuzul-web \
  -e WEB_API_BASE_URL=/api \
  -e WEB_PHOTO_ORIGIN=http://localhost:9000 \
  -e WEB_UPLOAD_ORIGIN=http://localhost:9000 \
  -e WEB_PRIMEUI_LICENSE \
  "$WEB_IMAGE" >/dev/null
# Same-origin front on 127.0.0.1:4200 (never on other interfaces): /api/ to the API on the host, the rest to the
# web container. The config travels in an env var rather than a bind mount (no Windows path translation).
MSYS_NO_PATHCONV=1 docker run -d --name "$PROXY_CONTAINER" --network "$NETWORK" -p 127.0.0.1:4200:80 \
  --add-host=host.docker.internal:host-gateway \
  -e PROXY_CONF="$(cat "$E2E_DIR/proxy.conf")" \
  "$PROXY_IMAGE" sh -c 'printf "%s\n" "$PROXY_CONF" > /etc/nginx/conf.d/default.conf && exec nginx -g "daemon off;"' \
  >/dev/null
log "web container $WEB_CONTAINER and proxy $PROXY_CONTAINER started"

# --- API: short holds ---
# Hold of 1 minute and an expiry run every 5 s: the expired-hold spec waits ~70 s instead of 10 minutes
APP_HOLD_MINUTES=1 APP_EXPIRY_INTERVAL=PT5S \
  nohup java -jar "$JAR" >"$STATE_DIR/api.log" 2>&1 &
API_PID=$!
echo "$API_PID" >"$STATE_DIR/api.pid"
log "API starting (pid $API_PID, jar $(basename "$JAR"), log $STATE_DIR/api.log)"

wait_for "web" "$BASE_URL/config.json" 60 '"apiBaseUrl"'
api_up "$API_PID"
wait_for "API through the proxy" "$BASE_URL/api/v1/cities" 30 cities
log "stack is up: npm run e2e"

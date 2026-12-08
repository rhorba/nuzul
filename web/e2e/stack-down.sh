#!/usr/bin/env bash
# Stops what stack-up.sh started (proxy and web containers, their network, the API process). Leaves the compose
# stack running.
set -uo pipefail

E2E_DIR=$(cd "$(dirname "$0")" && pwd)
STATE_DIR="$E2E_DIR/.stack"
WEB_CONTAINER=nuzul-web-e2e
PROXY_CONTAINER=nuzul-proxy-e2e
NETWORK=nuzul-e2e

log() { printf '[stack-down] %s\n' "$*"; }

for container in "$PROXY_CONTAINER" "$WEB_CONTAINER"; do
  if docker rm -f "$container" >/dev/null 2>&1; then
    log "removed container $container"
  fi
done
docker network rm "$NETWORK" >/dev/null 2>&1 && log "removed network $NETWORK"

if [ -f "$STATE_DIR/api.pid" ]; then
  pid=$(cat "$STATE_DIR/api.pid")
  if kill "$pid" 2>/dev/null; then
    # Spring shuts down gracefully on SIGTERM (Linux); Git Bash ends a Windows process outright
    for _ in $(seq 1 30); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    kill -9 "$pid" 2>/dev/null || true
    log "stopped API (pid $pid)"
  fi
  rm -f "$STATE_DIR/api.pid"
fi

if curl -s --max-time 2 -o /dev/null http://localhost:8080/; then
  log "warning: something still listens on :8080"
fi

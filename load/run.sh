#!/usr/bin/env bash
# Story 6.4: k6 load runs against the local stack (Git Bash or Linux). LOCAL ONLY: compose credentials, a throwaway
# Keycloak client and users per run (load/k6/lib/keycloak.js).
#
#   bash load/run.sh up            build the API image (Jib), start compose (+ observability), start the API container
#   bash load/run.sh spike         500 VUs on a 10-room hotel, then the SQL + Prometheus oracle
#   bash load/run.sh reads         search + hotel page at a ramping rate, API memory sampled every 2 s
#   bash load/run.sh idempotency   50 VUs, one guest, one Idempotency-Key, then the SQL oracle
#   bash load/run.sh rate          reserve p95 gate: 15/s for 60 s, then a 150/s flash step past sell-out, SQL oracle
#   bash load/run.sh down          stop and remove the API container (compose keeps running)
#
# The API runs as the production image with the production pod's memory limit (1 Gi) and JAVA_TOOL_OPTIONS
# (deploy/helm/nuzul/values.yaml), so its memory figures compare with the devops doc. 4 CPUs: the pod has no CPU limit,
# so its JVM sizes GC, JIT and thread pools from the node's 4 OCPUs (OCI Ampere free tier), not from this machine's.
# Results (k6 summaries, oracle output, memory samples) go to load/results/<run id>/ (not committed).
set -euo pipefail

LOAD_DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$LOAD_DIR/.." && pwd)
NETWORK=nuzul_default
API_CONTAINER=nuzul-api-load
API_IMAGE=nuzul-api:load
K6_IMAGE=grafana/k6:2.4.0
PROMETHEUS=${PROMETHEUS_URL:-http://localhost:9090}
RUN_ID=${RUN_ID:-$(date +%s)}
RESULTS="$LOAD_DIR/results/$RUN_ID"

log() { printf '[load] %s\n' "$*"; }
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
psql_q() { docker compose -f "$ROOT/compose.yaml" exec -T postgres psql -U nuzul -d nuzul -v ON_ERROR_STOP=1 -c "$1"; }
prom() {
  curl -fsS --get "$PROMETHEUS/api/v1/query" --data-urlencode "query=$1" \
    | sed -E 's/.*"value":\[[^,]*,"([^"]*)"\].*/\1/; t; s/.*/0/'
}

up() {
  if [ "${LOAD_SKIP_BUILD:-}" != "1" ]; then
    log "building $API_IMAGE (Jib, linux/amd64, tests skipped)"
    (cd "$ROOT/api" && ./mvnw -q -B package jib:dockerBuild -DskipTests -Dspotless.check.skip=true -Djacoco.skip=true \
      -Djib.to.image="$API_IMAGE" -Djib.from.platforms=linux/amd64)
  fi
  log "compose up (with the observability profile)"
  docker compose -f "$ROOT/compose.yaml" --profile observability up -d --wait
  docker rm -f "$API_CONTAINER" >/dev/null 2>&1 || true
  log "starting $API_CONTAINER (1 Gi, 4 CPUs, production JVM flags)"
  # Tokens say iss=http://localhost:8180/realms/nuzul (compose KC_HOSTNAME): the issuer stays that, keys come from the
  # in-network Keycloak. 8080 is published so the lgtm Prometheus scrapes it as it scrapes a host API.
  MSYS_NO_PATHCONV=1 docker run -d --name "$API_CONTAINER" --network "$NETWORK" -p 8080:8080 \
    --memory 1g --memory-swap 1g --cpus 4 \
    -e JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=50 -XX:+ExitOnOutOfMemoryError" \
    -e DB_URL=jdbc:postgresql://postgres:5432/nuzul -e DB_USER=nuzul -e DB_PASSWORD=change-me \
    -e REDIS_URL=redis://redis:6379 -e ES_URL=http://elasticsearch:9200 -e KAFKA_BOOTSTRAP=kafka:29092 \
    -e OIDC_ISSUER_URI=http://localhost:8180/realms/nuzul -e OIDC_AUDIENCE=nuzul-api \
    -e SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_JWK_SET_URI=http://keycloak:8080/realms/nuzul/protocol/openid-connect/certs \
    -e SMTP_HOST=mailpit -e SMTP_PORT=1025 \
    -e APP_SEED_ENABLED=true \
    -e MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT=http://lgtm:4318/v1/traces -e TRACING_SAMPLE=0.1 \
    "$API_IMAGE" >/dev/null
  local deadline=$((SECONDS + 240))
  until curl -fsS --max-time 3 http://localhost:8080/actuator/health 2>/dev/null | grep -q '"UP"'; do
    if [ $SECONDS -ge $deadline ] || [ -z "$(docker ps -q --filter "name=^${API_CONTAINER}$")" ]; then
      log "API not up; last log lines:"; docker logs --tail 40 "$API_CONTAINER" 2>&1 || true; exit 1
    fi
    sleep 3
  done
  log "API up (http://localhost:8080)"
}

k6_run() {
  local script=$1; shift
  mkdir -p "$RESULTS"
  log "k6 $script (run $RUN_ID)"
  MSYS_NO_PATHCONV=1 docker run --rm --network "$NETWORK" \
    -v "$(winpath "$LOAD_DIR/k6"):/scripts:ro" -v "$(winpath "$RESULTS"):/results" \
    -e RUN_ID="$RUN_ID" "$@" \
    "$K6_IMAGE" run --summary-export "/results/$script-summary.json" "/scripts/$script.js" \
    2>&1 | tee "$RESULTS/$script.txt"
  return "${PIPESTATUS[0]}"
}

# The run's hotel, found by the name lib/hotel.js gives it
HOTEL_FROM="FROM hotel h JOIN room_type rt ON rt.hotel_id = h.id"
HOTEL_WHERE="WHERE h.name = 'Load Riad $RUN_ID'"

sql_oracle() {
  log "oracle: inventory per night (reserved must never exceed total)"
  psql_q "SELECT ri.night, ri.total, ri.reserved $HOTEL_FROM JOIN room_inventory ri ON ri.room_type_id = rt.id $HOTEL_WHERE ORDER BY ri.night" \
    | tee -a "$RESULTS/oracle.txt"
  log "oracle: reservations by status"
  psql_q "SELECT r.status, count(*) AS reservations, sum(r.rooms) AS rooms $HOTEL_FROM JOIN reservation r ON r.room_type_id = rt.id $HOTEL_WHERE GROUP BY r.status ORDER BY r.status" \
    | tee -a "$RESULTS/oracle.txt"
}

counters() {
  printf '%s held=%s confirmed=%s sold_out=%s oversell_blocked=%s replays=%s\n' "$1" \
    "$(prom 'sum(reservations_held_total{application="nuzul-api"})')" \
    "$(prom 'sum(reservations_confirmed_total{application="nuzul-api"})')" \
    "$(prom 'sum(reservation_sold_out_total{application="nuzul-api"})')" \
    "$(prom 'sum(inventory_oversell_blocked_total{application="nuzul-api"})')" \
    "$(prom 'sum(idempotency_replays_total{application="nuzul-api"})')" | tee -a "$RESULTS/oracle.txt"
}

# Prometheus scrapes every 15 s locally: wait for one scrape after the run before reading the counters
settle() { log "waiting 35 s for Prometheus to scrape the final counters"; sleep 35; }

spike() {
  mkdir -p "$RESULTS"
  counters before
  local rc=0; k6_run spike || rc=$?
  settle; counters after; sql_oracle
  return $rc
}

idempotency() {
  mkdir -p "$RESULTS"
  counters before
  local rc=0; k6_run idempotency || rc=$?
  local ids
  ids=$(grep -o 'IDEM id=[0-9a-f-]*' "$RESULTS/idempotency.txt" | sort -u | wc -l)
  log "oracle: distinct reservation ids among the 201 answers = $ids (must be 1)" | tee -a "$RESULTS/oracle.txt"
  [ "$ids" -eq 1 ] || rc=1
  settle; counters after; sql_oracle
  return $rc
}

rate() {
  mkdir -p "$RESULTS"
  counters before
  local rc=0; k6_run reserve-rate || rc=$?
  settle; counters after; sql_oracle
  return $rc
}

reads() {
  mkdir -p "$RESULTS"
  log "sampling $API_CONTAINER memory every 2 s -> memory.csv"
  echo "time,mem_usage,cpu" > "$RESULTS/memory.csv"
  ( while docker ps -q --filter "name=^${API_CONTAINER}$" | grep -q .; do
      docker stats --no-stream --format "$(date +%T),{{.MemUsage}},{{.CPUPerc}}" "$API_CONTAINER" >> "$RESULTS/memory.csv" 2>/dev/null
      sleep 2
    done ) &
  local sampler=$! rc=0
  k6_run reads || rc=$?
  kill "$sampler" 2>/dev/null || true
  log "memory peak: $(cut -d, -f2 "$RESULTS/memory.csv" | tail -n +2 | sort -h | tail -1)"
  return $rc
}

down() { docker rm -f "$API_CONTAINER" >/dev/null 2>&1 && log "removed $API_CONTAINER" || true; }

case "${1:-}" in
  up) up ;;
  spike) spike ;;
  reads) reads ;;
  idempotency) idempotency ;;
  down) down ;;
  rate) rate ;;
  *) sed -n '2,14p' "$0"; exit 2 ;;
esac

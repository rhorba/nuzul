# Load test report: Nuzul (story 6.4)

> k6 against the local stack, 2026-12-14/15. Scripts in `load/k6/`, runner `load/run.sh`, raw results in
> `load/results/` (not committed). Release gate from the test strategy: **zero double bookings under a 500-guest
> spike**. Latency NFRs from the system design: reserve p95 < 500 ms, search p95 < 300 ms, hotel page p95 < 250 ms.

## Verdict

| Check | Target | Result | |
|---|---|---|---|
| Spike correctness: 500 guests, 10 rooms | exactly 10 held + confirmed, 490 `SOLD_OUT`, `reserved ≤ total` | 10 / 490 / 0 oversell, in **every** run (12 runs, all configurations) | ✅ |
| Reserve p95 at the designed peak (15/s) | < 500 ms | **77 ms** | ✅ |
| Reserve p95 at 10× peak (150/s, past sell-out) | < 500 ms | **308 ms**, 0 dropped | ✅ |
| Idempotency storm: 50 parallel requests, one key | 1 reservation | 1 id, 49 replays | ✅ |
| Search p95 (ramp to 100/s) | < 300 ms | **53 ms** | ✅ |
| Hotel page p95 (ramp to 50/s) | < 250 ms | **32 ms** | ✅ |
| API memory under load | inside the pod limit | peak **812 MiB / 1 GiB** | ✅ |
| Spike reserve latency (500 in one instant) | reported, not gated | p95 **1.87 s** | ℹ️ |

## Setup

- **API:** the production image (Jib, `eclipse-temurin:21-jre`) in a container with the production pod's limits:
  1 GiB memory, `-XX:MaxRAMPercentage=50`, 4 CPUs (the k3s node's 4 Ampere OCPUs; the pod has no CPU limit).
  Hikari pool 10 (default), 10 % trace sampling.
- **Dependencies:** `compose.yaml` with the observability profile (Postgres 16, Redis, Elasticsearch, Kafka, Keycloak,
  grafana/otel-lgtm). Windows 11 + Docker Desktop: slower I/O than the k3s node, so absolute numbers are pessimistic.
- **Data:** each run creates its own hotel (`Load Riad <run id>`), Keycloak users and client in k6 `setup()` through
  the admin APIs, and retires them in `teardown()`; the realm file is unchanged.
- **Oracles:** k6 thresholds, then SQL (`room_inventory` reserved vs total, reservations by status) and the Prometheus
  counters (`reservations_held_total`, `reservation_sold_out_total`, `inventory_oversell_blocked_total`,
  `idempotency_replays_total`).

## Scenarios

| Script | Shape | Gates |
|---|---|---|
| `spike.js` | 500 VUs × 1 reserve at the same instant, 10 rooms × 2 nights; winners confirm | counts only (10 / 490 / 0 other, 10 confirmed) |
| `reserve-rate.js` | 1000 rooms × 1 night; **steady** 15 reserves/s × 60 s, then **flash** 150/s × 30 s (sells out in < 1 s); 500 guests round-robin | p95 < 500 ms per step, 1000 held, 0 other |
| `idempotency.js` | 50 VUs, one guest, one `Idempotency-Key` | 1 distinct reservation id |
| `reads.js` | search ramp to 100/s + hotel page ramp to 50/s over 3m45s, API memory sampled every 2 s | p95 per NFR, < 1 % errors, 0 dropped |

## Findings

### 1. Pod memory: 512 Mi was too small (fixed)
The first spike OOM-killed the API at the 512 Mi limit: ~726 MiB RSS idle. The Helm values now set limit 1 Gi, request
768 Mi, `MaxRAMPercentage=50` (user decision, 2026-12-14). Under load the API peaks at 812 MiB, 79 % of the limit.

### 2. Virtual threads on JDK 21 stalled the JVM under burst (fixed: platform threads)
With `spring.threads.virtual.enabled=true`, spike reserve p95 swung from 5.7 s to 31.8 s between identical runs, and one run
returned two 401s: the JWKS refresh from Keycloak timed out after 15 s, and Redis reads timed out too, although neither
touches the database pool. `-Djdk.tracePinnedThreads=short` showed carriers pinned inside `synchronized` by the SMTP
send (confirmation mail), the Kafka consumer fetch and ShedLock (around a pool checkout). JDK 21 has one carrier per CPU
(4 here), so a few pinned carriers stop every virtual thread.

| Spike, same image | reserve p95 | errors |
|---|---|---|
| virtual threads (3 runs) | 25.9 s · 31.8 s · 6.4 s | 2× 401 |
| platform threads (cold · warm) | 8.4 s · 3.4 s | none |

`application.yml` now sets virtual threads off; Helm sets no override. Revisit on JDK 24+, where JEP 491 removes
pinning on `synchronized`.

### 3. The spike's latency is a queue, not a bug
All 500 requests arrive in the same instant: about 33× the designed peak of ~15 reservations/s (system design, capacity
math). Each request needs several short pool checkouts (idempotency look-up, room type, the hold transaction), and the
pool has 10 connections, so the last requests wait. With platform threads the spike's reserve p95 is 1.87 s, fully
correct. The `p(95)<500` threshold first put on `spike.js` mixed the NFR with this burst; the spike now gates
correctness only, and `reserve-rate.js` gates the NFR at the designed peak and at 10×.

### 4. A lock-free sold-out pre-check was tried and reverted
Hypothesis (2026-12-14): sold-out requests queue on the hot row lock while holding a connection, so answer them first
from a lock-free read (`StayAvailability.stayTotals`). Built test-first and passed both reviews, then measured:

| `reserve-rate.js`, platform threads | steady p95 | flash p95 | flash dropped |
|---|---|---|---|
| with pre-check | 65 ms | 3.31 s ❌ | 187 |
| without | 77 ms | **308 ms** ✅ | 0 |

The extra pool checkout on every request costs more than the lock wait it skips: a sold-out hold transaction rolls back
in milliseconds, so the lock queue stays short at real arrival rates. Reverted; recorded as rejected option (d) in the
system design.

## Final runs (platform threads, no pre-check)

| Run | Result |
|---|---|
| `b3-rate-noprecheck` | steady p95 77 ms (p99 516 ms) · flash p95 308 ms (p99 494 ms) · 1000 held · 4,400 sold out · 0 other · 0 dropped |
| `b3f-spike2` | reserve min 146 ms, median 807 ms, p95 1.87 s, max 2.4 s · 10 held, 490 sold out, 10 confirmed · nights 10/10 reserved |
| `b3f-idempotency` | 1 distinct id among the 201 answers · 49 replays |
| `b3f-reads` | search p95 53 ms (max 318 ms) · hotel p95 32 ms (max 165 ms) · 0 errors · 0 dropped · memory peak 812 MiB |

`inventory_oversell_blocked_total` stayed at 0 throughout: the guarded UPDATE did all the refusing and the
`inventory_no_oversell` CHECK never had to.

## Limits and follow-ups (not built)
- One API instance; prod runs 2 (HPA 2–4), which doubles the pool and halves the per-pod queue.
- The local Docker Desktop disk is slower than the node's; re-run `reserve-rate.js` on k3s when the cluster is live.
- No CI job: these runs take ~15 min and need the full stack (decision 2026-12-14).

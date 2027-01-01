# Decision Log
<!-- Tracks architecture decisions, approach selections, tool choices -->
<!-- Format: ### [YYYY-MM-DD HH:MM] ARCHITECTURE/APPROACH/TOOL — Title -->


### [2026-11-16] [BRAINSTORM] Scope and stack
Options: 🟢 compose-only · 🟡 Balanced (monolith + Helm/k3s + Terraform S3/CloudFront + SonarCloud + OTel) · 🔴 microservices on EKS.
**Owner picked 🟡 Balanced.** Chat UI = React + TS. Names: nuzul (hotel), hdra (chat).
Rationale: market data — Angular 35/53, React 21/53, gaps MongoDB 13, AWS 12, Vue 12, SonarQube 9, ES 5–8, Helm 8, WebSocket 6.

### [2026-11-17] [BRAINSTORM] — Sprint 0 scope
- Chosen: Full Sprint 0 (0.1→0.4) this session; latest stable versions (Boot 3.5.x, Modulith 1.4.x, Angular + PrimeNG latest).
- Rejected: skeletons-only (leaves CI red-risk to next session); Sprint 0 + 1.1 (too long for one checkpointed session).

### [2026-11-17] [EXECUTE] — Spring Boot 4.1.2 instead of 3.x
- Initializr no longer offers 3.x; 3.5 OSS support ended mid-2026. Owner chose 4.1.2. Docs + CLAUDE.md updated.

### [2026-11-18] [BRAINSTORM] — room_inventory partitioning (story 1.1)
- Options: 🟢 SQL DO-block window + DEFAULT partition · 🟡 Java migration + scheduled job · 🔴 pg_partman extension
- Chosen: 🔴 pg_partman (owner pick). Accepts custom Postgres image across compose / Testcontainers / CI / k3s.
- Binding §3 rules unchanged.

### [2026-11-18] [DECISION] — gosu CVE in postgres image
- Option B chosen (owner): replace bundled gosu with Debian package; fallback A (.trivyignore) if Debian build also flagged.

### [2026-11-19 09:20] [BRAINSTORM] — Story 1.2 approach
- Options: Simple (service + JPA only) / Balanced (hexagonal domain + ports + adapters) / Comprehensive (+ETag, PLATFORM_ADMIN override, HotelChanged event).
- Chosen by owner: Balanced. Shared baseline: realm-role converter, built-in problem+json, @PreAuthorize, owner-scoped queries (404 not 403), no DELETE (status INACTIVE).
- Rationale: ADR-2 compliance, ArchUnit rules become non-vacuous; Comprehensive items are YAGNI until 3.2 / later.

### [2026-11-19 12:50] [BRAINSTORM] — Story 1.3 ownership boundary
- Options: Simple (inventory SQL joins catalog tables) / Balanced (catalog public RoomTypeOwnership API, inventory upserts own tables) / Comprehensive (+EXISTS in upsert, GET read-back, range payloads).
- Chosen by owner: Balanced. Shared baseline: single-statement upsert with `WHERE reserved <= EXCLUDED.total`, all-or-nothing 409 INVENTORY_BELOW_RESERVED, window [today, today+180) in APP_TIME_ZONE → 400 NIGHT_OUTSIDE_WINDOW.
- Rationale: keeps Modulith boundary verifiable; TOCTOU harmless (owner/hotel_id immutable); read-back is story 5.2.

### [2026-11-19 15:45] [BRAINSTORM] — Story 1.4 reserve() guard
- Options: Simple (doc's plain range UPDATE + 40P01 retry) / Balanced (one statement: ordered FOR NO KEY UPDATE CTE + conditional UPDATE, MANDATORY-tx module API, deadlock-freedom IT, doc updated, retry in 2.1) / Comprehensive (+@Retryable now, release(), oversell metric).
- Chosen by owner: Balanced. Rationale: deadlock-free by lock order not by retry; still one round trip (doc's rejected option (b) was two round trips); retry/release belong with 2.1/2.3/2.4 transaction boundaries.

### [2026-11-19 18:20] [DECISION] — 1.4 guard SQL final form (owner, via blocker protocol)
- Finding: under READ COMMITTED, Postgres evaluates CHECK on a provisional row built from the statement-snapshot tuple before detecting the concurrent update and recomputing; any column taken from r can trip 23514 on a valid sale. Reproduced in ReserveLockWaitIT and raw PG16.
- Options: A) all columns from locked values (`SET reserved = l.reserved + :rooms, total = l.total`) / B) PL/pgSQL two-statement function (migration) / C) keep current (500 on concurrent total raise).
- Chosen by owner: A. Rule amended from "never write total" to "never changes total" (rewritten with the value held under our own row lock).

### [2026-11-20] [BRAINSTORM] — Story 1.5 seed approach
- Chosen: 🟡 Java seeder (ApplicationRunner, app.seed.enabled default off) through existing use cases; fixed random seed; idempotent with night top-up; pin Keycloak admin id for owner_sub.
- Rejected: 🟢 Flyway SQL (bypasses domain rules, window goes stale); 🔴 daily top-up job (YAGNI until ShedLock in 2.4).
- Also: new PR feature/1.4-reserve-guard → main to repair stacked-merge gap.

### [2026-11-20] [BRAINSTORM] — Story 2.1 idempotency
- Chosen: 🟡 Redis response cache (GET → replay) + Postgres serializes: reservation row inserted BEFORE reserve(), parallel duplicate waits on UNIQUE(guest_sub, idempotency_key), gets 23505, replays the stored row. Redis SET after commit (24 h); Redis down → PG path only. Drops design step "PENDING NX / 409 IN_PROGRESS" (conflicts with gate 3) → update system-design doc.
- Key reuse with different body → 422 IDEMPOTENCY_KEY_REUSED.
- Rejected: 🟢 PG only (no Redis CV signal yet); 🔴 NX lock + polling (flaky gate 3).

### [2026-11-21] [BRAINSTORM] — Story 2.2 confirm flow
- Chosen: 🟡 pay outside any tx + compensate. tx1: HELD & unexpired → begin payment (reuse active PENDING or insert, partial unique index one active per reservation). Charge outside tx, provider idempotency key = payment id. tx2: conditional UPDATE HELD→CONFIRMED where hold_expires_at > now; 0 rows & not CONFIRMED → refund → 410. Declined → FAILED, 402, hold stays HELD.
- Refinement: reuse PENDING instead of 409 PAYMENT_IN_PROGRESS (double-click → one charge, both 200; timeout → resumable).
- Rejected: 🟢 FOR UPDATE across provider call (tx open during external call); 🔴 reconciliation job (YAGNI with fake provider).

### [2026-11-21] [BRAINSTORM] — Story 2.3 cancel
- Policy frozen at hold (V3: reservation.refundable NOT NULL DEFAULT false, free_cancel_until TIMESTAMPTZ NULL; backfill from rates). refundable = every night refundable; deadline = check-in day 00:00 in app zone − strictest free_cancel_hours.
- Cancellable: HELD (early release, no money) and CONFIRMED (refund when free). Rejected: live rates at cancel (admin edits change guest terms); CONFIRMED only.

### [2026-11-21] [BRAINSTORM] — Story 2.4 expiry job
- Chosen: 🟡 ShedLock 7.10.1 (JDBC provider, V4 shedlock table) on a 30 s schedule + per-reservation tx: SELECT … FOR UPDATE SKIP LOCKED (HELD, past hold_expires_at) → conditional HELD→EXPIRED → release. Up to 500 candidates per run (design doc's batch size reinterpreted as a per-run cap: one row per tx avoids cross-room-type deadlocks with cancel/hold).
- Rejected: 🟢 no ShedLock (every pod scans); 🔴 metrics now (stack in 6.3). 7.11.0 skipped (< 2 weeks old).

### [2026-11-23] [DECISION] — Story 2.5 approach: B (balanced)
- Bucket4j+Redis (Lettuce) per-guest bucket, 30 POST/min on /api/v1/reservations/** → 429 RATE_LIMITED + Retry-After.
- Active-hold cap 5 in the hold tx, exact under concurrency via pg_advisory_xact_lock(hashtext(sub)) → 429 TOO_MANY_ACTIVE_HOLDS; idempotent replays answered before the cap.
- Redis down → fail open (matches idempotency cache); cap + 10-min expiry still bound abuse.
- Micrometer counter nuzul.ratelimit.rejected{rule}; limits in application.yml.
- IDOR: traceability table in test strategy pointing at existing per-resource tests. Rejected C (per-IP, tiers, duplicate IDOR matrix) as YAGNI.

### [2026-11-23] [DECISION] — 2.5 interval refill accepted (review L5)
- Bucket refills the full capacity once per period, so a guest can burst up to 2× capacity (60) around a period boundary. Accepted: still bounded, and the active-hold cap limits inventory impact. Add a smaller greedy limit only if smoothing is ever needed.

### [2026-11-24 10:05] [BRAINSTORM] — Story 3.1 approach
- Options: 🟢 ADR-4 poller + idempotent consumer helper | 🟡 + lag gauge, attempts/last_error (V5), consumer DLT, retention cleanup | 🔴 Modulith event externalization (reverses ADR-4)
- Chosen: 🟡 BALANCED (user)
- Why: lag alert (>60 s) and poison-row handling are already in system design; keeps ADR-4

### [2026-11-25] [DECISION] — Story 3.2 approach 🟡
- User picked 🟡: HotelPricesChanged from rate bulk; catalog events keyed by hotelId; synchronous alias-swap reindex (PLATFORM_ADMIN); ES Java client (not Spring Data); search reads via catalog HotelSnapshots + inventory MinPrices public APIs

### [2026-11-25] [DECISION] — Elasticsearch 9.4.8 (was 8.19.25)
- Boot 4.1.2 ships elasticsearch-java/rest5 9.4.8 (sends compatible-with=9; ES 8 rejects it; no 8.x Rest5 client). User chose to move compose + docs to ES 9.4.8.
- ES health indicator disabled (same fail-open reasoning as Redis). User-approved.

### [2026-11-26] [DECISION] — 3.2 B3 reindex live-write safety: catch-up after swap
- Options: A) catch-up after swap (re-upsert hotels with catalog outbox rows created since reindex start − 1 min) / B) listener dual-writes to the in-progress index (needs shared state: migration or ES discovery).
- Chosen by owner: A. Why: no migration, listener stays single-target, correct across replicas (outbox is in Postgres); cost: edits during a reindex reach search seconds later.

### [2026-11-26] [DECISION] — 3.2 B3 search-indexer retries ES outages
- Options: own error handler with capped backoff for ES transport errors / runbook only / defer.
- Chosen by owner: retry longer. Poison payloads still go straight to DLT. Cost: partition blocks while ES is down (acceptable: search is eventually consistent, catalog writes unaffected).

### [2026-11-26] [DECISION] — 3.2 B4 scope: owner picked all four review leftovers
- Missing-alias self-heal; rate-limited WARN on outage retries; orphan <alias>-* index cleanup on swap; transient Postgres errors retried like ES outages in search-indexer.

### [2026-11-27 10:15] [BRAINSTORM] — Story 3.3 search approach
- Options: 🟢 page→batched PG availability, short pages, R4j core breaker + PG fallback, latency histogram · 🟡 + over-fetch/search_after + Redis hit cache · 🔴 + geo/full-text/sorts/bulkhead/dashboards.
- Chosen (owner): 🟢 + sort by price asc (ES sort on minPriceByMonth.<checkIn month>).
- Why: matches system-design §"search" and UX "sort by price"; YAGNI on fill-pages/cache until Sprint 4 UI shows need.

### [2026-11-30] [BRAINSTORM] — 3.4 Notifier approach (owner pick)
- Chosen: 🔴 Comprehensive — `email_outbox` table (V7) filled by the "notification" consumer inside handleOnce; ShedLock-scheduled sender renders Thymeleaf + sends via JavaMailSender with bounded retries/backoff, parks after max attempts, deletes sent rows after retention; plus notifications metric and Logback email masking (security §5).
- Events: ReservationConfirmed, ReservationCancelled, ReservationExpired email the guest; ReservationHeld is claimed and ignored.
- Language: bilingual FR + EN in one email → guest-locale column dropped (YAGNI, bilingual covers it).
- Correction to the brainstorm wording: an email outbox shrinks the duplicate window (SMTP 250 then crash before marking sent) but cannot close it, SMTP is not transactional. Mitigation: deterministic Message-ID `<event-id@nuzul>` so receiving MTAs can dedupe.
- Rejected: 🟢 (send inside consumer tx, SMTP outage burns Kafka retries → DLT), 🟡 (same + metrics/masking).

### [2026-11-30] [EXECUTE] — 3.4 stale email rule (owner pick)
- Skip superseded: the sender sends a row only if the reservation's current status still matches the email kind; otherwise the row becomes SKIPPED (V7 CHECK gains SKIPPED; V7 is unpushed, so edited in place). Rejected: send in event order, always send.

### [2026-12-01 00:20] [BRAINSTORM] — 4.1 options (pending owner pick)
- 🟢 Build-time environment.ts config; home-grown signal translation service; tokens in memory.
- 🟡 Runtime /config.json (one image for every env); Transloco runtime i18n with a switch that needs no reload; in-memory tokens + silent SSO check on reload; auth interceptor + role guard; full token set, dark mode, self-hosted fonts.
- 🔴 🟡 plus @angular/localize compile-time i18n (one build per locale, /fr and /en paths in nginx) and a Playwright login smoke.

### [2026-12-01 00:30] [DECISION] — 4.1 approach: 🟡 Balanced (owner pick)
- Runtime /config.json, Transloco, angular-auth-oidc-client 22 (in-memory storage + silent SSO check), interceptor + role guard, full tokens + dark mode + fontsource fonts.
- Dev env defaults accepted: WEB_OIDC_ISSUER=http://localhost:8180/realms/nuzul, WEB_OIDC_CLIENT_ID=nuzul-web, WEB_API_BASE_URL=/api (ng serve proxy → :8080).
- Libraries checked: @jsverse/transloco 8.4.0 (peer core >=16), angular-auth-oidc-client 22.0.3 (peer >=20), @fontsource-variable/inter + fraunces 5.3.0.
### [2026-12-01 01:30] [DECISION] — web initial bundle budget warning 500 → 700 kB (error stays 1 MB): Aura preset + PrimeNG core already 523 kB raw (118 kB gzip) before 4.1; auth + i18n add more; pages lazy-load.

### [2026-12-01 09:45] [DECISION] — 4.1 B4 auth choices
- Silent iframe renew (not refresh tokens): in-memory tokens + reload needs prompt=none, and angular-auth-oidc-client 22 uses one mechanism per config. Deviates from security §3 "refresh tokens rotate" for the SPA; access token stays 5 min.
- roleGuard: signed in without role → not-found (mirrors API 404-not-403). Keycloak-down feedback on guarded routes deferred until a route uses the guard (Sprint 5).
- Web initial budget warning 700 → 800 kB (error 1 MB): the OIDC client (~134 kB) is needed before first render.

### [2026-12-01 11:50] [BRAINSTORM] — 4.2 options (pending owner pick)
- 🟢 Fixed city list in the SPA; hand-written TS types for the one endpoint; filters in URL query; "load more".
- 🟡 New public GET /api/v1/cities (distinct active cities, cached) + fixed amenity keys translated in the SPA; types generated by openapi-typescript from a committed api-docs snapshot (an IT writes it, CI fails on drift); filters in URL; load more; skeletons, degraded notice, empty/error states.
- 🔴 🟡 plus PrimeNG AutoComplete over cities with accent-insensitive matching, numbered pages, client-side sort toggles, and a map view.

### [2026-12-01 11:55] [DECISION] — 4.2 approach: 🟡 Balanced + city picked from a list (owner)
- GET /api/v1/cities (public), city dropdown; no change to the search API's exact city match.
- openapi-typescript types from a committed API spec snapshot, CI drift check; filters in the URL; load more; skeleton/degraded/empty/error states.

### [2026-12-02 09:15] [DECISION] — 4.2 card link to hotel page removed until 4.3 (owner)

### [2026-12-02 12:00] [BRAINSTORM] — 4.3 hotel page options (pending owner pick)
- 🟢 public GET /api/v1/hotels/{id}?stay → room types with available + stayTotal from Postgres; page with disabled Reserve; card link back. 🟡 + Redis 30s cache, per-night breakdown, sold-out state, stay editor, OpenAPI snapshot. 🔴 + photos (presign, S3/CloudFront, gallery).

### [2026-12-02 12:10] [DECISION] — 4.3 approach: 🟡 Balanced (owner)
- Public GET /api/v1/hotels/{id} in search module (reads catalog + inventory), Redis 30s cache fail-open, per-night breakdown, sold-out/too-small states, stay editor, disabled Reserve until 4.4; no photos.

### [2026-12-06 11:40] [DECISION] — Guests capped at 30 in the API (owner)
- Shared stay rule (search + hotel page): 1–30 guests, matching the web form. Bounds the anonymous hotel-page cache key space (quality review medium on 4.3 B2).

### [2026-12-06] [BRAINSTORM] — 4.4 options (pending owner pick)
- 🟢 Reserve → sign in if needed → POST hold → hold page (countdown from holdExpiresAt, summary via router state, lost on reload) → test-card choice → confirm → confirmation; 409/410/402 states.
- 🟡 🟢 + GET /api/v1/reservations/{id} (owner-scoped 404) so the hold/confirmation pages survive reload and sign-in redirects; server-clock offset for the countdown; Idempotency-Key kept per attempt (double click/reload = one hold); demo card form that never sends a card number (token built client-side).
- 🔴 🟡 + release hold button, Stripe test-mode Elements, inline sold-out alternatives.

### [2026-12-06] [DECISION] — 4.4 approach: 🟡 Balanced (owner)

### [2026-12-07 16:20] [DECISION] — 4.5 approach: mix = Simple base + all four extras (≈ Balanced)
- Picked by user: real paging (page/size ≤ 50/hasMore), Upcoming / Past split, Continue to payment for live holds, header link + accessible cancel dialog.
- Rejected: keyset paging, status filters, cancellation reason, receipt (YAGNI).

### [2026-12-08] [DECISION] — 4.6 Playwright approach: Balanced
- Options: Simple (local dev stack, DB edits, no CI) · Balanced (own hotel per run via admin API, real 1-minute hold, prod nginx image, CI job on main with trace + video) · Comprehensive (+ cancel, FR/EN, declined card, axe, every PR).
- User picked Balanced.

### [2026-12-08] [DECISION] — CORS gap: document same-origin, remove unused APP_CORS_ORIGIN (in 4.6 B3)
- Options: fix docs (same-origin, no CORS, drop unused property) · wire CORS in the API · log only. User picked fix docs in 4.6 B3.

### [2026-12-09] [DECISION] — search minPrice after paging: Balanced (user pick)
- Chosen: index each month's highest rate (maxPriceByMonth) and pre-filter minPrice in ES as a necessary condition (mirror of maxPrice), one reindex; web shows "load more" on an empty page with hasMore for the residual cases.
- Rejected: web-only (guest clicks through empty pages); cursor-based full pages (API contract change, YAGNI now).

### [2026-12-10 11:02] [DECISION] — PrimeUI license badge: option A (user picked)
- A) User obtains a free Community License key; optional `primeuiLicense` in /config.json from env PRIMEUI_LICENSE, passed to providePrimeNG({ license }). Rejected: B (wire only, key later), C (leave + document). Hiding the badge is not allowed by the license.

### [2026-12-11] [DECISION] — PrimeUI license badge: skipped (user)
- User: the license is optional, skip it. Supersedes option A of 2026-12-10; no wiring, no PRIMEUI_LICENSE. The dev/demo badge + console warning stay as a known cosmetic item.

### [2026-12-11] [DECISION] — dev npm advisories: 🟢 Simple (user pick)
- npm audit fix (in-range lockfile) + typescript-eslint pin 8.72.1 → 8.75.0 (angular-eslint 22.8.0 if required). Rejected: CI full-audit gate, Dependabot/Renovate (YAGNI).

### [2026-12-11] [DECISION] — tzdata: 🟡 Balanced (user pick)
- Risk record + devops doc corrected (needs tzdata >= 2026c; update local JDK) + API startup WARN when the JVM's tzdb version < 2026c, unit-tested. Rejected: bundling tzdata via tzupdater (YAGNI, floating 21-jre tag stays current).

### [2026-12-11] [DECISION] — stale E2E hotels: 🟢 Simple (user pick)
- One-off: retire active "E2E Riad%" hotels via the existing admin API (index follows via events), check search. Rejected: reusable script, hard-delete endpoint (YAGNI).

### [2026-12-12] [BRAINSTORM] — v1.0 release order
- Options: 🟢 RC video now, tag later · 🟡 build 6.1–6.4 first, then 6.5 · 🔴 rescope v1.0 to Sprints 1–5, tag now.
- Chosen: 🟡 B (user). Order: 6.1 Helm + Argo CD → 6.2 Terraform → 6.3 observability → 6.4 k6 report → 6.5 video + tag v1.0.0.
- Rationale: Helm (8/53) and AWS (12/53) are CV gaps the PRD targets; tag should mean production-ready.

### [2026-12-12] [BRAINSTORM] — Story 6.1 Helm scope
- Options: 🟢 app chart only · 🟡 app chart + deploy/platform operator CRs (CNPG, ECK, Strimzi, Redis/Keycloak values) + Argo app-of-apps, kubeconform with CRD schemas · 🔴 + live OCI deploy, TLS, sealed secrets.
- Chosen: 🟡 B (user). No live deploy; cluster reachability unconfirmed (not needed for B).

### [2026-12-13] [BRAINSTORM] — Story 6.2 approach: 🔴 Comprehensive (user pick)
- Options: 🟢 single root + CI · 🟡 + bootstrap state root, terraform test (mock providers), tflint · 🔴 🟡 + KMS CMK, cross-region replication, GitHub OIDC plan role.
- Chosen: 🔴 Comprehensive. Constraint kept from UNDERSTAND: validate-only, no AWS account → OIDC role is defined and validated, CI plan step stays gated off until a role ARN variable exists.
- Deviation from devops doc: native S3 lockfile instead of DynamoDB lock (Terraform ≥1.10); doc to be updated.
- Exception noted: CNPG on k3s (off-AWS) cannot use IRSA → scoped IAM user + access key in a k8s Secret.

### [2026-12-13] [BRAINSTORM] — Story 6.3 approach: 🟡 Balanced (user pick)
- Options: 🟢 metrics + JSON logs + Loki, no traces · 🟡 + traces via Spring Boot 4 native OpenTelemetry (OTLP → Tempo), Kafka + JDBC spans, grafana/otel-lgtm in compose · 🔴 OTel Java agent in image + SLO burn-rate alerts + scrape IT.
- Chosen: 🟡. Deviation from system design ("OpenTelemetry Java agent") → Boot-native OTel; to be recorded in the doc.

### [2026-12-14] [DECISION] — 6.3 logs reach Loki as Boot's plain pattern (user pick, 🟢)
- Options: plain text + regex (chosen) / wire ECS JSON with masking in the encoder / defer logs.
- Why: lines already carry [traceId-spanId] and are email-masked; JSON would need masking re-done in the encoder. Revisit if log fields are ever queried beyond level and trace id.

### [2026-12-14] [DECISION] — 6.4 k6: 🟡 Balanced (user pick)
- Spike (500 VUs, 10 rooms → 10 held+confirmed, 490 409, SQL + Prometheus oracle) + read scenario vs p95 NFRs with API memory + idempotency storm (one key, one hold). Local compose + API jar; users and a load-test client created in k6 setup via the local Keycloak admin API (realm file unchanged). Report in docs/ with Grafana evidence. No CI job (🔴, later if needed).

### [2026-12-14] [DECISION] — API pod memory: 1Gi limit, 768Mi request, MaxRAMPercentage=50 (user pick A)
- Options: A 1Gi/50 % (chosen) · B 768Mi/45 % (no margin) · C keep 512Mi and shrink the JVM (own story if ever).
- Cost: +1 GiB for 2 replicas, inside the 24 GB allowance. Devops doc budget to update in 6.4 B4.

### [2026-12-15] [DECISION] — 6.4 reserve latency: A, lock-free sold-out pre-check (user "yes" to the recommended option)
- Options: A pre-check before the hold transaction (chosen) · B bigger pool (still queues on the same lock) · C accept and document.
- How: HoldService calls the existing StayAvailability.stayTotals (read-only, no locks) after the replay look-ups and before HoldTransaction; absent → SoldOutException. The guarded UPDATE + inventory_no_oversell stay the only guard.
- Spec delta: a guest at the active-holds cap asking for a sold-out stay now gets 409 SOLD_OUT instead of 429. Recorded in system design §2 (inventory logic).

### [2026-12-15] [DECISION] — 6.4 reserve latency, second pick: A (user)
- Options: A platform threads + keep pre-check + spike latency report-only + reserve-rate.js gate at designed peak (chosen) · B keep virtual threads via JDK 25 base image · C revert pre-check, document, follow-up story.
- Applied: spring.threads.virtual.enabled=false (application.yml; Helm sets no override, so prod follows); spike.js keeps correctness thresholds only; new load/k6/reserve-rate.js (15/s × 60 s, then 150/s × 30 s past sell-out, 1000 rooms, both steps p95<500) + `run.sh rate`.
- Pre-check stays only if the flash step shows it earns its place (else revert).

### [2026-12-16 09:55] [BRAINSTORM] — story 6.5 approach
- Picked: 🟡 BALANCED — add cancel.e2e.ts, 3 green runs, record all flows, tag v1.0.0, GitHub release with video.
- Storage: .recordings/ git-ignored, video attached to the GitHub release (default, user did not object).

### [2026-12-16 11:35] [DECISION] — PrimeUI license badge: ship v1.0.0 as is (option B)
- User: "forget the key just continue". Badge listed as a known issue in the release notes; fix (Community key via WEB_PRIMEUI_LICENSE) deferred to a later patch release.

### [2026-12-16 12:10] [DECISION] — release versioning
- Sprint 5 (admin UI, bulk edit, photos) not built, but PRD puts it in v1.0 and 2026-12-14 order was 6.4 → S5 → 6.5. User picked: tag v0.9.0 pre-release now, v1.0.0 after Sprint 5.

### [2026-12-17] [BRAINSTORM] — story 5.1 admin UI options presented
- Options: 🟢 3 routed pages + forms; 🟡 + dialogs inline + status toggle + e2e; 🔴 + admin shell layout + optimistic locking (If-Match). Awaiting user pick.

### [2026-12-17] [DECISION] — story 5.1: 🟡 BALANCED picked by user
- Routed pages under /admin (HOTEL_ADMIN guard), room types in a PrimeNG dialog, status tag, 400/404 handling, one Playwright e2e (create hotel + room type).

### [2026-12-18] [DECISION] — story 5.2 approach: 🟢 Simple (user pick)
- GET /admin/room-types/{id}/calendar?from&to (night, total, reserved, priceMad, refundable; capped range, owner-scoped 404).
- Web: read-only 90-night grid + one bulk-edit form (range → total and/or price+refundable); 409 nights highlighted with reserved count.
- Total + price = two PUTs, inventory first; partial success reported. Rejected: per-cell edit, weekday filter, atomic combined endpoint (YAGNI).

### [2026-12-18] [DECISION] — Vitest cold-start flake: raise global test timeout to 15 s in Batch 3 (separate chore commit)
- User said "start" without picking; default taken because CI must stay green (CTS rule 11) and the flake rose to 1 in 3 local runs. Reversible one-liner.

### [2026-12-20] [DECISION] — story 5.3 scope
- User accepted all recommendations: Terraform photos bucket + CloudFront + IAM in 5.3 (mock-tested only); guest hotel page shows photos via CDN_BASE_URL; admin upload + delete only; no search thumbnail / HotelPhotoAdded indexing (YAGNI).

### [2026-12-20] [DECISION] — story 5.3 approach: SIMPLE (presign → PUT → confirm)
- Presign writes nothing; confirm HEADs object (size/type/key prefix) then inserts hotel_photo (V9); delete removes row + object; cap 30/hotel checked at presign + confirm.
- Size/type enforced by signing Content-Type + Content-Length on the PUT (presigned PUT has no content-length-range).
- Orphans from abandoned uploads: bucket lifecycle, no job. IAM widens to Put+Get+Delete on photos/* — update devops §113.
- Rejected: BALANCED (PENDING rows + cleanup job), COMPREHENSIVE (S3 events/SQS, thumbnails) — YAGNI.

### [2026-12-21 09:30] [DECISION] — 5.3: 409 PHOTO_ALREADY_CONFIRMED is a silent success
- Choice: A. The admin photos page drops the upload row and re-reads the list, with no error toast (the photo is live).
- Already implemented in admin-photos.page.ts and covered by two specs; this records the user's sign-off.

### [2026-12-21 10:25] [DECISION] — 5.3 Batch 4 infra choices (DevOps, within the approved SIMPLE option)
- SSE-S3, not KMS: hotels/* is public through the CDN anyway; KMS would need grants for CloudFront and presigned PUTs.
- "hotels/* only" is enforced by the bucket policy (GetObject on hotels/* for this distribution's SourceArn), with one default cache behaviour.
- The API user gets s3:ListBucket so a missing upload is 404 (PHOTO_NOT_UPLOADED), not 403; it lists names only.
- The planned move to IA after 90 days was dropped (YAGNI: objects under 128 KB, CDN misses would pay retrieval). No WAF, logging or custom cert yet (checkov skips carry the reasons).
- New required variable web_origins (https only, no wildcard) feeds S3 CORS.
### [2026-12-20 21:40] [BRAINSTORM] — Admitting Hdra to the shared platform
- Picked (owner, Hdra 6.1 "do the recommended"): keep Redis passwordless, add one NetworkPolicy peer (namespace hdra AND its api pods); hdra realm imported by hand like nuzul's, no KeycloakRealmImport. Rejected: Redis ACL users (needs password rollout in Nuzul too).

### [2026-12-23 09:49] [DECISION] — story 6.6: PrimeUI license key first (option 🟡)
- User picked "Add the key first" over releasing v1.0.0 with the badge. Supersedes the 2026-12-16 "ship as is". Key: free Community License, requested by the user, in the local .env as WEB_PRIMEUI_LICENSE, never committed.

### [2027-01-01] [DECISION] — public demo beside Mizan, light version (owner)
- Owner picked the light version over the full platform: the full one installs a second cert-manager and, with Hdra, asks for more than the node's 4 CPUs. Shared: Mizan's Kafka, Keycloak, Traefik, cert-manager, otel-lgtm. Own: PostgreSQL, Elasticsearch, Redis, one API, one web.
- Off in the demo: photo upload (no bucket), emails (no mail server), self-registration, backups.

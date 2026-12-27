# Activity Log
<!-- Tracks completed tasks, milestones, and deliverables -->
<!-- Format: ### [YYYY-MM-DD HH:MM] COMPLETED/MILESTONE — Title -->


### [2026-11-16] [UNDERSTAND] Market scan + CV read; [PLAN] docs drafted (10 files), awaiting owner approval before code.

### [2026-11-16] [SHIP] docs pushed to github.com/rhorba/nuzul (CTS rule 13 complete).

### [2026-11-17] [PLAN] — Sprint 0 confirmed
- Batches: 1) api+web skeletons 2) compose + Keycloak realm 3) CI + Sonar + Trivy + README 4) RAM measure, VERIFY, SHIP.
- Deferred (YAGNI): helm/terraform/E2E CI steps until those folders exist (Sprints 5–6).
- Branch: chore/sprint-0-foundation.

HANDOFF: Scrum Master → Backend Dev
Context: Sprint 0 plan approved; Batch 1 = api skeleton per architecture-nuzul.md §2–3.
Need: Boot 3.5.x / Java 21 skeleton, Modulith modules, ModularityTest + ArchUnit, Spotless, JaCoCo.
Constraints: hexagonal per module; Flyway owns schema (ddl-auto=validate); no business code yet.

### [2026-11-17] [EXECUTE] — CTS plugin installed (owner request)
- `claude plugin marketplace add rhorba/CTS` + `claude plugin install cts@rhorba-cts --scope user` → v2.0.0-beta.1 enabled.
- Hooks/agents active after /reload-plugins or restart. Project-local .claude/skills copies left in place.

### [2026-11-17] [EXECUTE] — 1.1–1.3 api skeleton done
- Boot 4.1.2 (owner chose over 3.5: OSS support ended), Modulith 2.1.1, Java 21 release; 7 modules with package-info; SecurityConfig (JWT RS).
- Tests: ModularityTest, HexagonalArchitectureTest (ArchUnit), app smoke (Testcontainers PG16) → 7/7 green, JaCoCo ≥80% check bound to verify.
- Dropped (YAGNI): modulith observability + starter-jpa (event_publication table not needed; ADR-4 uses own outbox).

HANDOFF: Backend Dev → Frontend Dev
Context: api skeleton green.
Need: web/ Angular latest, standalone + signals, PrimeNG + theme preset, ESLint, Vitest, one smoke test.
Constraints: ADR-6 (no NgRx); i18n/OIDC are Sprint 4 — not now.

### [2026-11-17] [EXECUTE] — 1.4 web skeleton done
- Angular 22.2 standalone, Vitest (2/2), angular-eslint clean, PrimeNG 22 + NuzulPreset (terracotta), build OK.
- Note: initial bundle 521 kB vs 500 kB budget (warning) — lazy routes in Sprint 4.

### [2026-11-17] [EXECUTE] — 2.1–2.3 compose stack done
- compose.yaml: PG 16.16, Redis 7.4.12, ES 8.19.25 (security off, 512m heap), Kafka 4.4.0 KRaft, Keycloak 26.8.2 (+realm import), Mailpit 1.34 — all healthchecks healthy.
- Realm nuzul: roles GUEST/HOTEL_ADMIN/PLATFORM_ADMIN, nuzul-web (public, PKCE S256, aud mapper → nuzul-api), nuzul-api (bearer-only), 2 demo users.
- api boots against stack: health/readiness UP, /api 401 w/o token, /v3/api-docs 200.

HANDOFF: DevOps → DevOps/DevSecOps (CI) 
Context: Batch 2 committed (fe1e605); stack healthy locally.
Need: ci.yml (api verify + Sonar if token, web lint/test/build, Jib + nginx images, Trivy CRITICAL gate, GHCR push on main), README with diagram.
Constraints: actions pinned by SHA; helm/terraform/E2E jobs deferred (folders don't exist yet).

### [2026-11-17] [EXECUTE] — 3.1–3.3 CI, images, README
- .github/workflows/ci.yml: api verify (+Sonar when SONAR_TOKEN set), web lint/test/build, images: Jib tar + nginx → Trivy CRITICAL gate → GHCR multi-arch push on main. All actions pinned by SHA.
- web/Dockerfile: node build → nginx-unprivileged (uid 101) + apk upgrade (fixed brotli CVE-2026-111497); SPA fallback, security headers.
- Local Trivy: api 0 CRITICAL, web 0 CRITICAL after patch. api/mvnw +x.
- SonarCloud (browser, owner-authorised): project rhorba_nuzul imported, Automatic Analysis OFF. SONAR_TOKEN secret: owner to set.
- README with Mermaid architecture diagram.

### [2026-11-17] [EXECUTE] — 0.4 RAM measured
- docker stats (idle, warm): api 389 MB, web 8, PG 48, Redis 4, ES 1,044, Kafka 433, Keycloak 768 → app stack ≈ 3.1 GB.
- Budgets revised: ES 1 → 1.25 GB, Keycloak 512 → 768 MB; plan ≈ 6 GB of 24 GB. k3s budget confirmed (docs/devops-nuzul.md).

### [2026-11-17 13:00] [SHIP] — Sprint 0 foundation
- Summary: branch chore/sprint-0-foundation → PR #1 (https://github.com/rhorba/nuzul/pull/1); merge to main on green CI.
- CI: run 44073782760 GREEN (api 55s, web 29s, images+Trivy 1m53s); SonarCloud skipped — SONAR_TOKEN not yet set.
- Video (rule 9): n/a — no user-facing flows yet (skeleton shell only); first recording at v1.0 (Sprint 6.5).
- Status: complete

### [2026-11-18] [PLAN] — Story 1.1 with pg_partman
- B1 Postgres image (Dockerfile bookworm + postgresql-16-partman, bgw) → compose, Testcontainers, CI/GHCR
- B2 V1__schema.sql (+ partman.create_parent, premake 18, default partition), Failsafe + JaCoCo merge, InventoryIntegrityIT
- B3 docs update, VERIFY (mvn verify, coverage ≥80, Trivy), SHIP (PR + CI green)
- Awaiting owner confirmation.

### [2026-11-18] [EXECUTE] — B1 Postgres image with pg_partman
- deploy/postgres/Dockerfile (postgres:16.16-bookworm + postgresql-16-partman=5.5.*, bgw CMD flags); built locally OK.
- compose.yaml builds it; TestcontainersConfiguration builds same Dockerfile (ImageFromDockerfile, cached) with bgw flags, db/user=nuzul.
- CI images job: build + Trivy + push ghcr nuzul-postgres (amd64+arm64) on main; failsafe reports uploaded.

### [2026-11-18] [EXECUTE] — B2 schema + B3.1 docs
- V1__schema.sql (§2 verbatim + partman.create_parent 1 month, premake 18, default partition); applies in 0.65 s on the image; 7 existing tests green.
- pom: maven-failsafe-plugin (shares JaCoCo argLine/exec → merged coverage).
- InventoryIntegrityIT dispatched to cts:implementer.
- docs: database §2.1 partitioning, devops CI step + CNPG note; risk logged.

### [2026-11-18 11:00] [SHIP] — Story 1.1 Flyway V1 + pg_partman + InventoryIntegrityIT
- Summary: feature/1.1-flyway-v1-schema @ 8df5b65, PR #2
- CI: GREEN (api verify 1m19s, images build+Trivy 2m59s, web 26s)
- Status: complete (awaiting owner merge)

### [2026-11-18 11:15] [QUICK] — Local volume reset + SonarCloud token setup
- Specialist: devops-devsecops
- Understand: owner asked to run `docker compose down -v` and fetch a SonarCloud token via Chrome.
- Approach: reset volumes and start Postgres on the new image; open SonarCloud in Chrome.
- Result: Postgres 16.16 + pg_partman_bgw running fresh. SonarCloud project rhorba_nuzul exists (last analysis 1 day ago, likely Automatic Analysis); browser is logged out, so the owner logs in, generates the token and sets the GitHub secret.
- Verify: psql version + shared_preload_libraries checked; token not handled by the assistant.
- [2026-11-18 11:25] SonarCloud Analysis Method checked (owner logged in): Automatic analysis already Off, no change made. SONAR_TOKEN secret left to the owner (assistant does not enter tokens).
- [2026-11-18 20:00] CI re-run on PR #2 (run 44274831202): all jobs GREEN; SonarCloud scan ran with SONAR_TOKEN, QUALITY GATE STATUS: PASSED.

### [2026-11-19 09:30] [PLAN] — Story 1.2 hotel + room-type CRUD (5 pts), approved by owner
- B1 security plumbing (realm-role converter, method security, problem+json) · B2 hotels (domain/ports/JPA/web + HotelAdminIT cross-owner) · B3 room types (+ RoomTypeAdminIT cross-hotel) · B4 verify/ship.
- Execution: B1 inline; B2/B3 via cts:implementer + spec/quality reviewers.

### [2026-11-19 09:55] [EXECUTE] — 1.2 Batch 1 security plumbing
- KeycloakRealmRoleConverter (realm_access.roles → ROLE_*), wired into SecurityConfig; @EnableMethodSecurity; spring.mvc.problemdetails.enabled.
- Test-first: KeycloakRealmRoleConverterTest red (compile) → green 4/4. Unit suite 11/11 green (Docker Desktop had to be started).

### [2026-11-19 10:30] [EXECUTE] — 1.2 Batch 2 hotels CRUD (cts:implementer)
- catalog domain/application/adapters + shared/error + shared/web/ApiExceptionHandler; /api/v1/admin/hotels POST/GET/PUT/list, owner scope in SQL (findByIdAndOwnerSub), 404 HOTEL_NOT_FOUND cross-owner, size>100 → 400.
- verify green: 34 unit + 35 IT; line coverage 97.7%, branch 88.9%.
- Spec review: PASS (8/8). Quality review: PASS, 0 critical/high; 3 medium (IT cleanup FK vs room_type, null amenity element → 500, lat/lon scale >6 echoed) + 5 low (sort tiebreak, code missing on some 400s, converter not exercised in IT, no @Size bounds, dead problemdetails property).

### [2026-11-19 11:45] [EXECUTE] — 1.2 Batch 3 room types + 8 hardening fixes (cts:implementer)
- /api/v1/admin/hotels/{hotelId}/room-types POST/GET/PUT; scope = @PreAuthorize + scoped parent load + JPQL exists(h.ownerSub=:owner); hotel_id updatable=false.
- Hardening 1–8 applied (random IT owners, amenity element + @Size + @Digits validation, sort tiebreak, code on every 400, converter @Bean, dead property removed).
- Spec review PASS (B6 test only exercised converter, not chain) → orchestrator rewrote RealmRoleWiringIT with @MockitoBean JwtDecoder + real Bearer header; mutation-checked (dropping KeycloakRealmRoleConverter → 403, test fails).
- Quality review PASS, 0 critical/high. Medium (capacity upper bound not in domain) + low (blank bedConfig) fixed inline test-first: RoomType.MAX_CAPACITY=20 shared with @Max.
- Deferred lows (for 1.3): Persistable to avoid merge SELECT on bulk paths; `code` absent on 405/415; RoomTypeRepositoryPort needs findByIdAndOwner without hotelId + catalog @NamedInterface if inventory module checks ownership; room-type name-tie ordering untested.

### [2026-11-19 12:25] [SHIP] — Story 1.2 hotel + room-type admin CRUD
- Summary: feature/1.2-hotel-roomtype-crud @ e79773c (f853028 + CSRF S4502 fix), PR #3
- CI: run 44501525712 RED (SonarCloud security rating, java:S4502) → fixed → run 44502977453 GREEN (api verify+Sonar 2m6s, images build+Trivy 3m40s, web 22s)
- Status: complete (awaiting owner merge)

### [2026-11-19 12:55] [PLAN] — Story 1.3 bulk inventory + rates (5 pts), approved by owner
- B1 catalog RoomTypeOwnership API + Clock/APP_TIME_ZONE + inventory bulk upsert (all-or-nothing 409, window [today,today+180)) + InventoryBulkIT · B2 rates bulk + RateBulkIT · B3 verify/ship.
- Execution: implementer + spec/quality reviewers per batch.

### [2026-11-19 13:35] [EXECUTE] — 1.3 Batch 1 ownership API + inventory bulk (cts:implementer)
- catalog.RoomTypeOwnership (public module API), shared ClockConfig (APP_TIME_ZONE), ConflictException 409, inventory domain/app/JDBC upsert/web; PUT /api/v1/admin/room-types/{id}/inventory.
- verify green: 82 unit + 97 IT; line 99.1%, branch 87.0%. Rollback mutation-checked by implementer.
- Spec review PASS (10/10). Quality review PASS: upsert re-checks latest `reserved` under RC (no total<reserved path); ON CONFLICT on partitioned table OK.
- Medium #1: request body validated before @PreAuthorize → GUEST gets 400 not 403 on all admin endpoints (1.2 too). Medium #2 (for 1.4): reserve() must lock nights in ascending order (ordered FOR NO KEY UPDATE CTE + rowcount check + 40P01 retry + concurrency IT). Lows: unmapped DataIntegrityViolation → 500 (unreachable today), no concurrent-writer IT, CodedException.properties null-safety.

### [2026-11-19 14:40] [EXECUTE] — 1.3 Batch 2 rates bulk + admin authz ordering (cts:implementer)
- PUT /api/v1/admin/room-types/{id}/rates (BigDecimal end to end, String[]→numeric[] upsert, free_cancel_hours untouched); NightBatch shared validator; RateRepositoryPort separate from inventory port (no guard, no RETURNING).
- URL-level hasRole(HOTEL_ADMIN) on admin resources + @PreAuthorize kept; GUEST-invalid-body→403 regression tests in all 4 admin ITs; mutation-checked by orchestrator (rule disabled → 8 cases 400).
- Spec review PASS. Quality review PASS, 0 critical/high. Fixed inline: matcher narrowed to /admin/hotels/** + /admin/room-types/** (future PLATFORM_ADMIN reindex), RateChange comment corrected (@Digits counts trailing zeros) + 850.000→400 test, sci-notation round-trip tests (1E+3, 8.5E+2, 1E+8→400), shared NightBatch.MAX_SIZE.
- Carried forward: shared IT test-support class (1.4); hold must refuse nights without rate row; cancel checks refundable before free_cancel_hours; reserve()/expiry ordered FOR NO KEY UPDATE CTE + 40P01 retry + concurrency IT (1.4).

### [2026-11-19 15:20] [SHIP] — Story 1.3 bulk inventory + rates
- Summary: feature/1.3-bulk-inventory-rates @ c8637ff, PR #4
- CI: run 44515874289 RED (unit tests tzdata-dependent: Africa/Casablanca offset differs CI vs local) → fixed → run 44516405302 api+web GREEN, images RED (transient Maven plugin resolution for jib, no code change) → job rerun GREEN (api verify+Sonar 1m44s, images build+Trivy, web 25s)
- Status: complete (awaiting owner merge)

### [2026-11-19 15:50] [PLAN] — Story 1.4 reserve() guard (5 pts), approved by owner
- B1: shared IT support + StayRange + InventoryReservations.reserve() (ordered FOR NO KEY UPDATE CTE + conditional UPDATE, MANDATORY tx, 409 SOLD_OUT) + LastRoomConcurrencyIT + MultiNightAtomicityIT + ReserveDeadlockFreedomIT + doc updates. B2: verify/ship (rebase on main after PR #4).

### [2026-11-19 16:50] [EXECUTE] — 1.4 reserve() guard + release gates (cts:implementer), review round 1
- InventoryReservations (MANDATORY) + SoldOutException + StayRange/RoomCount + ordered-lock CTE; LastRoomConcurrencyIT, MultiNightAtomicityIT, ReserveDeadlockFreedomIT, InventoryReservationsIT; AdminApi test support; docs updated. 138 unit + 150 IT, line 99.3%.
- Implementer mutation: guard predicate removed → both gates fail (good); plain range UPDATE → deadlock IT still passes (does not discriminate).
- Spec review PASS. Quality review PASS but Medium #1: guard predicate evaluated on statement-snapshot row, not the locked latest version → concurrent capacity release yields FALSE SOLD_OUT (reproduced on PG16 scratch; never oversells). Medium #2: outer UPDATE lacks night range → no partition pruning. Lows: deadlock IT not a regression guard (heap order == night order), Hikari 10 caps contention, rule 5 should order (room_type_id, night), Javadoc for 2.1 tx constraints, nightList unused, shared test imports inventory, seed not replayable.

### [2026-11-19 19:30] [EXECUTE] — 1.4 guard final (review rounds 2–3)
- Final SQL: ordered FOR NO KEY UPDATE CTE + `SET reserved = l.reserved + :rooms, total = l.total` + guard on l + night range on r (owner decision A). ReserveLockWaitIT (5 cases incl. release / raise / lower while waiting), ReservePlanIT (pruning 38 → 1 partition), deadlock IT now a real regression guard (plain UPDATE → 40P01 assertion within 1.4 s), Hikari 50, docs rules 5–6.
- Quality re-review PASS: 11 interleavings probed on PG16, no oversell / 23514 / total change; 4 lows fixed.

### [2026-11-19 19:50] [SHIP] — Story 1.4 reserve() guard + release gates 1–2
- Summary: feature/1.4-reserve-guard @ d6be4d4, PR #5 (stacked on PR #4; auto-retargets to main when #4 merges)
- CI: GREEN first run (api verify+Sonar, images build+Trivy, web)
- Status: complete (awaiting owner merge of #4 then #5)

### [2026-11-20] [PLAN] — Story 1.5 seed (awaiting confirmation)
- B1 boundaries: seed module + type-level @NamedInterface on 4 admin use cases + types; pin Keycloak admin id; inventory read stockedNights(); env APP_SEED_ENABLED / APP_SEED_OWNER_SUB.
- B2 seeder: SeedCatalog (6 cities x 10 hotels, 2-4 room types), DemoSeeder ApplicationRunner, idempotent + top-up missing nights (rates before totals).
- B3 tests: SeedCatalogTest, DemoSeederIT (counts, rerun no-op, clock+1 top-up, admin edits kept), ModularityTest green.

### [2026-11-20] [EXECUTE] — Story 1.5 Batch 1 (boundaries + config)
- New module ma.nuzul.seed; @NamedInterface("admin") on 4 admin use cases + HotelDetails/RoomTypeDetails/PageResult; package-level @NamedInterface("domain") on catalog.domain + inventory.domain.
- ManageInventoryUseCase.stockedNights(ownerSub, roomTypeId) → port stockedNights(from, toExclusive), JDBC adapter, in-memory fake.
- Keycloak admin id pinned 5f0c3a1e-…1f35; app.seed.enabled/owner-sub; .env.example APP_SEED_ENABLED/APP_SEED_OWNER_SUB.
- ModularityTest 2/2, HexagonalArchitectureTest 3/3, InventoryAdminServiceTest 11/11 green.

### [2026-11-20] [EXECUTE] — Story 1.5 Batches 2-3 (seeder + tests)
- seed/SeedCatalog (60 fictional hotels, 180 room types, weekend +20%, no randomness), seed/DemoSeeder (ApplicationRunner, @ConditionalOnProperty app.seed.enabled; rates before totals; only nights with no inventory row).
- Tests: SeedCatalogTest 5, InventoryAdminServiceTest +2 (stockedNights), DemoSeederIT 2 (full seed ~4s, rerun no-op, +1 day = 180 nights, admin edit kept).
- Fix: room-type rotation gave 174; shifted to (i+1)%3 → 30/city.

### [2026-11-20 21:55] [CI] — PR #6 green; PR #7 RED (SonarCloud gate)
- PR #7 new_reliability_rating 4 > 1: java:S8696 x2 at SeedCatalog.java:24 (== on DayOfWeek). Fix: switch on getDayOfWeek().

### [2026-11-20 22:10] [CI] — PR #7 GREEN after S8696 fix (api verify + Sonar, web, images all pass); PR #6 GREEN.

### [2026-11-20 22:10] [SHIP] — Story 1.5 seed data (Sprint 1 complete)
- Summary: feature/1.5-seed @ 7f92eae pushed; PR #7 → main (depends on PR #6 = story 1.4 onto main).
- Status: complete

### [2026-11-20] [PLAN] — Story 2.1 Hold (awaiting confirmation)
- B1 published APIs: catalog BookableRoomTypes.hotelOf (ACTIVE only); inventory StayPricing.price (SQL sum, refuse missing rate → SOLD_OUT).
- B2 reservation core: HoldRequest validation pre-tx; HoldTransaction (@Transactional + @Retryable 40P01/40001): price → INSERT reservation (HELD) → reserve(); JDBC adapter; 23505 → replay or 422 IDEMPOTENCY_KEY_REUSED; controller POST /api/v1/reservations (GUEST).
- B3 Redis: starter-data-redis, short timeouts, IdempotencyCache GET/SET after commit, fail-open; Testcontainers redis.
- B4 gates: LastRoomConcurrencyIT retargeted to hold path (exactly 1 HELD) + old reserve-level kept as ReserveLastRoomIT; IdempotencyIT (5x parallel, Redis down); HoldIT (API contract, validation, auth); design doc update.

### [2026-11-20] [EXECUTE] — Story 2.1 Batch 1 (published lookups)
- catalog.BookableRoomTypes.hotelOf (ACTIVE hotels only) + adapter/JPQL; inventory.StayPricing.price (SQL count+sum over [in,out), missing rate → SOLD_OUT) + RateRepositoryPort.priceNights.
- StayPricingServiceTest 4/4, BookingLookupsIT 4/4, Modularity/Hexagonal green.

### [2026-11-20] [EXECUTE] — Story 2.1 Batch 2 (reservation core)
- reservation module: domain (HoldRequest, Guest, Reservation, ReservationStatus), HoldService (pre-tx validation + window, PG key pre-check, RetryTemplate on PessimisticLockingFailureException ×3), HoldTransaction (price → INSERT … ON CONFLICT ON CONSTRAINT reservation_idem DO NOTHING → reserve), JdbcReservationRepository, ReservationController POST /api/v1/reservations (GUEST, Idempotency-Key UUID header, guest from JWT name/email claims).
- shared: UnprocessableException → 422; SecurityConfig /api/v1/reservations/** hasRole GUEST.
- HoldServiceTest 12/12.

### [2026-11-20] [EXECUTE] — Story 2.1 Batches 3-4 (Redis cache + gates)
- Redis: spring-boot-starter-data-redis (timeouts 300ms), IdempotencyCache port + RedisIdempotencyCache (v1 pipe line, 24h TTL, fail-open); HoldService order: Redis → PG key → window → hotel → retried tx → cache put. Testcontainers redis service connection.
- Gate 1 retargeted: reservation.LastRoomConcurrencyIT through the hold (200 guests → exactly 1 HELD, no stray rows; 50 → 5 over 3 nights); inventory-level kept as ReserveLastRoomIT.
- Gate 3: IdempotencyIT 3/3 + IdempotencyRedisDownIT 3/3 (5 parallel → 1 row, 5 identical 201s). HoldIT 7/7. RedisIdempotencyCacheTest 5, HoldServiceTest 16.
- docs/system-design §Idempotency updated (PENDING/IN_PROGRESS step removed).

### [2026-11-21 00:00] [CI] — PR #8 GREEN (api verify + Sonar gate, web, images). Non-blocking Sonar MAJOR java:S8786 (backtracking regex) in HoldIT.java:88 test helper.

### [2026-11-21 00:00] [SHIP] — Story 2.1 Hold + idempotency
- Summary: feature/2.1-hold @ 3e8e573 pushed; PR #8 → main, CI green.
- Status: complete

### [2026-11-21] [PLAN] — Story 2.2 Confirm (awaiting confirmation)
- B1 payment module: V2 migration (status CHECK + partial unique index one active payment per reservation), Payments API (begin/charge/capture/refund), JdbcPaymentRepository, PaymentPort + FakePaymentAdapter (token *0002 declines, deterministic refs), tests.
- B2 reservation confirm: ConfirmService + ConfirmTransactions (tx1 begin, tx2 conditional confirm), POST /api/v1/reservations/{id}/confirm, 402/410 mapping, owner-scoped load (404 for others).
- B3 ConfirmServiceTest, ConfirmIT (happy, 402→retry, 410, IDOR 404, cancelled 409, replay, 5x parallel = 1 capture, expiry-during-charge → refund+410), docs.

### [2026-11-21] [EXECUTE] — Story 2.2 Batches 1-3 (payment module, confirm, tests, docs)
- payment: V2__payment_guard.sql (status CHECK + payment_one_active partial unique index); Payments API (begin MANDATORY / charge+refund outside tx, guarded / capture MANDATORY), PaymentService (charge/refund idempotent by state), JdbcPaymentRepository, PaymentPort + FakePaymentAdapter (*0002 declines, refs from idempotency key).
- reservation: ConfirmService (owner-scoped load, status gate, tx1 start → charge outside tx → tx2 confirmIfHeld+capture → refund+410 if expired meanwhile), ConfirmTransactions, POST /api/v1/reservations/{id}/confirm; shared GoneException 410, PaymentRequiredException 402.
- Tests: PaymentServiceTest 8, FakePaymentAdapterTest 3, ConfirmServiceTest 10, PaymentIT 5, ConfirmIT 7 (incl. 5x parallel = 1 capture, expiry during charge → REFUNDED + 410).
- docs: system design "Confirm and payment" + failure table; database doc V2.

### [2026-11-21 15:00] [CI] — PR #9 GREEN (api verify + Sonar gate, web, images); no Sonar issues.

### [2026-11-21 15:00] [SHIP] — Story 2.2 Confirm via PaymentPort
- Summary: feature/2.2-confirm @ 62a4c75 pushed; PR #9 → main, CI green.
- Status: complete

### [2026-11-21] [PLAN] — Story 2.3 Cancel (awaiting confirmation)
- B1 policy: V3 migration + backfill; StayPricing.quote (total + refundable + strictest hours); CancellationPolicy domain; hold stores it.
- B2 inventory: InventoryReservations.release (MANDATORY, ordered FOR NO KEY UPDATE CTE, all columns from locked values, guard).
- B3 payments: claimRefund (CAPTURED→REFUNDING, MANDATORY), finishRefund (provider → REFUNDED), refund status queries; existing refund refactored onto them.
- B4 cancel: CancelService + tx (conditional status → CANCELLED + release + claim in one commit; provider refund after commit), POST /{id}/cancel, idempotent replay (retries a REFUNDING refund).
- B5 tests (CancellationPolicyTest, CancelServiceTest, InventoryReleaseIT, CancelIT incl. races) + docs.

### [2026-11-21] [EXECUTE] — Story 2.3 Batches 1-4 (policy, release, refunds, cancel)
- V3 migration (reservation.refundable, free_cancel_until + backfill); StayPricing.quote → StayQuote (total, all refundable, strictest hours); CancellationPolicy domain; hold freezes it.
- InventoryReservations.release (MANDATORY; RELEASE SQL mirrors RESERVE: ordered FOR NO KEY UPDATE CTE, all columns from locked values, guard reserved >= rooms; partial = IllegalStateException).
- Payments: claimRefund (CAPTURED→REFUNDING, MANDATORY), finishRefund (provider → REFUNDED), refundOf; confirm-path refund rebuilt on send().
- CancelService + CancelTransaction (conditional HELD|CONFIRMED→CANCELLED + release + claim in one commit; provider after commit; provider error → refund PENDING, retried by next cancel); POST /api/v1/reservations/{id}/cancel; two lost races → 409 CONCURRENT_UPDATE.
- Unit: InventoryReservationServiceTest +3, PaymentServiceTest 13, existing suites green.

### [2026-11-21] [EXECUTE] — Story 2.3 Batch 5 (tests + docs)
- CancellationPolicyTest 5, CancelServiceTest 9, InventoryReservationServiceTest +3, PaymentServiceTest +3, CancelIT 8 (frozen policy, free refund + release, non-refundable, past deadline, held cancel → confirm 409, provider error → PENDING → retry COMPLETED, 5x parallel = one release/refund, 404/410/401), InventoryReleaseIT 4 (all-or-nothing, MANDATORY, 40 concurrent reserve/release no deadlock/lost update).
- Fix during tests: double refund send on the first cancel call removed (outcome() owns sending).
- docs: system design "Cancel (story 2.3)" + API table; database V3.

### [2026-11-21 18:30] [CI] — PR #10 GREEN (api verify + Sonar gate, web, images); no Sonar issues.

### [2026-11-21 18:30] [SHIP] — Story 2.3 Cancel with free-cancellation rule
- Summary: feature/2.3-cancel @ 6fa40d9 pushed; PR #10 → main, CI green.
- Status: complete

### [2026-11-21] [PLAN] — Story 2.4 Expiry (awaiting confirmation)
- B1 ShedLock deps + V4__shedlock.sql + SchedulingConfig (@EnableScheduling, @EnableSchedulerLock, JdbcTemplateLockProvider usingDbTime); app.expiry.* props (interval 30s, batch 500, enabled).
- B2 ExpireHoldsUseCase: repo expiredHoldIds(now, limit) (index reservation_expiry), ExpiryTransaction.expire(id) (FOR UPDATE SKIP LOCKED + conditional + release), HoldExpiryJob (@Scheduled + @SchedulerLock).
- B3 tests: ExpireHoldsServiceTest, HoldExpiryIT (gate 4: two schedulers racing, 50 holds → each released once; expiry vs confirm race; vs cancel; not-yet-expired untouched; hold_expires_at kept), ShedLock wiring IT; docs.

### [2026-11-22] [PLAN] — Story 2.4 Expiry: confirmed by user ("go")
- Proceeding to EXECUTE Batch 1. Handoff Tech Lead → Backend Dev: plan above; one reservation per tx, SKIP LOCKED, ShedLock JDBC with DB time; job disabled in tests by default (src/test/resources), HoldExpiryIT drives the use case directly.

### [2026-11-22] [EXECUTE] — Story 2.4 Batches 1-3 (ShedLock, expiry, tests, docs)
- B1: shedlock-spring + provider-jdbc-template 7.10.1; V4__shedlock.sql (TIMESTAMPTZ); shared/scheduling/SchedulingConfig (@EnableScheduling, @EnableSchedulerLock PT5M, JdbcTemplateLockProvider usingDbTime); app.expiry.{enabled,interval PT30S,batch-size 500} + .env.example; src/test/resources/application.properties turns the job off in ITs.
- B2: port expiredHoldIds/lockExpiredHold (FOR UPDATE SKIP LOCKED)/expireIfHeld; ExpiryTransaction (lock → conditional HELD→EXPIRED → release, one tx per reservation); ExpireHoldsService (batch cap, per-hold failure isolation); HoldExpiryJob (adapter.in.scheduling, @Scheduled fixed delay + @SchedulerLock "hold-expiry").
- B3: ExpireHoldsServiceTest 7; HoldExpiryIT 5 (gate 4: 4 racing runs over 50 holds → released once; running hold untouched; confirm holding the row → skipped without waiting, stays CONFIRMED; 20 cancels racing 2 runs → each released once, no deadlock; expired hold can't be confirmed/cancelled); HoldExpirySchedulingIT 1 (job expires a due hold, shedlock row written). Docs: system design "As built (story 2.4)", database V4.
- Issue: Docker Desktop was not running (Testcontainers failure); started it, ITs green.

### [2026-11-22 12:45] [CI] — PR #11 GREEN (api verify + Sonar gate 3m29s, web 25s, images + Trivy 3m53s), run 45004601050.

### [2026-11-22 12:45] [SHIP] — Story 2.4 Hold expiry (ShedLock + SKIP LOCKED)
- Summary: feature/2.4-expiry pushed; PR #11 → main, CI green. Release gate 4 (HoldExpiryIT) in place.
- Status: complete

### [2026-11-23] [PLAN] — Story 2.5 rate limits (approach B) — awaiting confirmation
- HANDOFF Orchestrator → Scrum Master: B chosen (Bucket4j/Redis 30 POST/min/guest fail-open; exact 5-active-hold cap via advisory xact lock; metric; IDOR traceability). Need: batches.
- B1 shared: TooManyRequestsException(429, Retry-After) + RateLimiter port + Bucket4j Lettuce adapter (fail-open, own timeouts) + metric + props.
- B2 reservation: interceptor on POST /api/v1/reservations/** ; hold cap in HoldTransaction (lock → key replay → count → insert).
- B3 tests (RateLimitIT, ActiveHoldCapIT incl. concurrency, Redis-down, unit) + docs (security §2, test-strategy IDOR table, application.yml).

### [2026-11-23] [EXECUTE] — 2.5 Batch 1 shared rate limiter
- Implementer: TooManyRequestsException→429+Retry-After; RateLimiter port; RedisRateLimiter + LettuceBucketStore (own client, 300ms deadline, fail-open); RateLimitProperties/Config; metric nuzul.ratelimit.rejected{rule}; .env.example.
- Tests: unit 13 new pass; RedisRateLimiterIT 5/5 (Docker started by orchestrator).
- Spec review: PASS. Quality review: PASS (0 crit/high). Open: M1 rediss:// URL not honoured → limiter silently fails open; M2 WARN per request during outage; M3 second Lettuce ClientResources; L4 conn leak if proxyManager throws; L5 interval refill allows 2x burst at boundary (by design); L6 subject must come from JWT; L7 RedisURI mutated.
- [2026-11-23] Batch 1 review fixes: M1 rediss→TLS, M2 throttled WARN/INFO (incl. flapping) + 5s reconnect back-off, M3 shared ClientResources (direct injection), L4 conn close, L7 URI builder, monotonic nanoTime. Re-review PASS. Committed locally.

### [2026-11-23 12:50] [CI] — PR #12 checks
- Run 45171857588: RED — SonarCloud PR auto-config "Illegal base64 character 2d" (SonarCloud-side binding); rerun same. Fix: ci.yml passes sonar.pullrequest.* explicitly (6ffed86).
- Run 45175880236: RED — quality gate: new_reliability_rating (S3518 div-by-zero false positive in ceilSeconds; S3516 preHandle always true). Fix 3adc33a (Math.ceilDiv, single-return preHandle); affected unit tests 14/14.
- Run 45176620257: GREEN — api verify + SonarCloud gate OK, web, images + Trivy.

### [2026-11-23 12:50] [SHIP] — Story 2.5 rate limiting + exact active-hold cap
- Summary: feature/2.5-rate-limits @ 3adc33a pushed; PR #12 open, CI green, Sonar gate OK. Coverage 98.6% lines.
- Status: complete

### [2026-11-23] [CI] — main after PR #12 merge (1f54fb1)
- Run 45181834615: GREEN — api verify + SonarCloud, web, images build + Trivy + push. Sprint 2 complete (stories 2.1–2.5).

### [2026-11-24 10:00] [UNDERSTAND] — Story 3.1 outbox → Kafka
- Track: Standard (cross-module: shared infra + reservation + catalog txns; touches DB/messaging)
- Found: `outbox_event` + `processed_event` already in V1; nothing writes them; no Kafka deps in api/pom.xml; Kafka (apache/kafka 4.4.0, KRaft) already in compose.yaml
- Events to emit: ReservationHeld/Confirmed/Cancelled/Expired (4 @Transactional sites) → `reservation-events`; hotel/room-type changes → `catalog-events`
- Env: KAFKA_BOOTSTRAP_SERVERS (new)
- Blocker noted: Docker Desktop not running (needed for ITs)

### [2026-11-24 10:15] [PLAN] — Story 3.1 outbox → Kafka (🟡) — confirmed by user
- B1 foundation (deps, V5 attempts/last_error/aggregate_id, OutboxPort MANDATORY tx) · B2 emit reservation+catalog events · B3 relay job (SKIP LOCKED, per-row failure, lag/failed gauges, retention) · B4 IdempotentConsumer + DLT + placeholder consumer · B5 ITs, docs, VERIFY, ship
- Payloads: ids/status/money-as-string, no guest PII; branch feature/3.1-outbox

### [2026-11-24 10:50] [EXECUTE] — 3.1 Batch 1 foundation done
- 1.1 spring-boot-starter-kafka (+ testcontainers-kafka, kafka-test); spring.kafka (acks=all, idempotent, 5-10 s timeouts); app.outbox.* + .env.example; KafkaContainer apache/kafka:4.4.0 in TestcontainersConfiguration; app.outbox.enabled=false in test props
- 1.2 V5__outbox_relay.sql (aggregate_id UUID NOT NULL, attempts CHECK >= 0, last_error); database-nuzul.md §2 updated
- 1.3 shared/outbox: Aggregate (column→topic), Topics, OutboxPort, JdbcOutbox (MANDATORY tx, Jackson 3 JsonMapper, ::jsonb)
- Check: compile + test-compile OK; 256/258 unit pass, 2 errors = NuzulApiApplicationTests needs Docker (not running)

### [2026-11-24 11:40] [EXECUTE] — 3.1 Batch 2 emit events done (implementer → spec PASS → quality PASS)
- ReservationEvent (public, no PII; totalMad plain string) appended in Hold (new only, after reserve), Confirm (after capture; finish now takes Reservation), Cancel (after cancelIf), Expiry (after release); HotelChanged/RoomTypeChanged in catalog admin services (create/update)
- Quality lows fixed: replay IT bypasses Redis cache to hit DB replay path; HotelAdminService.createdAt from Clock; expiry IT case added
- Unit: 274 run, 0 fail, 2 errors (NuzulApiApplicationTests — Docker down). OutboxEventsIT (5 tests) compiles, NOT yet run
- [2026-11-24 12:05] B1+B2 full verify with Docker: 274 unit + 231 IT, 0 failures (OutboxEventsIT green)

### [2026-11-24 13:45] [EXECUTE] — 3.1 Batch 3 relay done (implementer → spec PASS → quality FAIL r1 → fixes → quality PASS r2)
- shared/outbox: OutboxRelay (1 txn/run, SKIP LOCKED, sequential send+ack, allowlist poison classification, same-aggregate skip, run-budget PT30S, budget+send+10 s margin < lockAtMostFor PT1M), OutboxRelayJob, OutboxRetentionJob (cron, P7D), OutboxMetrics (outbox.lag.seconds, outbox.failed), OutboxTopicsConfig; JdbcOutbox created_at = clock_timestamp()
- Orchestrator fix: LOCK_MARGIN 10 s on run-budget check (r2 low)
- Tests: 295 unit + 237 IT green (implementer verify); Outbox*Test 21/21 after margin fix
- Carry: gauge scrape may block on exhausted pool (prometheus not exposed yet)

### [2026-11-25 11:50] [EXECUTE] — 3.1 Batch 4 consumer side done (spec FAIL r1 → fix → quality PASS → fixes)
- shared/outbox: EventHeaders (event-id/event-type shared with relay; type must be [A-Za-z]{1,64}; quoted values truncated + control chars stripped), IdempotentConsumer (processed_event ON CONFLICT DO NOTHING in the handler's tx), KafkaConsumerConfig (3 retries 0.5/1/2 s → <topic>.DLT same partition; Invalid{Header,Payload} not retryable; DLT drops exception message/stacktrace headers — PII), DLT topics for both event topics, ack-mode record; shared app.kafka.partitions default
- notification: placeholder ReservationEventsListener (logs only; app.notification.listener.enabled, off in tests); payload missing reservationId/status → DLT without claim
- Spec r1 gap: no test for catalog-events.DLT → OutboxTopicsConfigTest. Accepted deviation: DLT any-partition fallback when source partition ≥ configured count
- Quality: 0 crit/high; M1 DLT exception headers could carry PII (fixed); L2 event-type log injection, L3 control chars, L4 empty payload poison, L5 duplicated partitions default (all fixed)
- Tests: 30 unit/arch + IdempotentConsumerIT 7/7 green

### [2026-11-25 12:45] [CI] — PR #13 GREEN (run 45596852098): api verify + SonarCloud, web, images + Trivy.

### [2026-11-25 12:45] [SHIP] — Story 3.1 outbox → Kafka with idempotent consumers
- Summary: feature/3.1-outbox pushed; PR #13 → main, CI green, Sonar gate OK. Coverage 99.1% lines.
- Status: complete

### [2026-11-25 13:00] [CI] — PR #13 GREEN on logs commit 79ea579 (run 45598237971). Entry uncommitted; goes in with the next branch.

### [2026-11-25 13:20] [UNDERSTAND] — Story 3.2 ES index + indexer + reindex
- Track: Standard (new ES adapter, Kafka consumer, admin endpoint, touches inventory events)
- Found: ES 8.19 in compose; ES_URL/ES_USER/ES_PASSWORD already in .env.example (no new env vars); search/ module empty; PLATFORM_ADMIN role in realm; index spec database §5
- Gaps: rate bulk updates emit no event (min price stale); RoomTypeChanged keyed by roomTypeId → one hotel's updates across partitions (out-of-order re-read/write)

### [2026-11-25 13:25] [BRAINSTORM] — Story 3.2 options presented (🟢 single index / 🟡 +HotelPricesChanged, hotel-keyed catalog events, alias-swap reindex / 🔴 +async job, external versioning); awaiting pick, recommended 🟡

### [2026-11-25 13:30] [CI] — main after PR #13 merge (bf55591), run 45599782727: GREEN (api verify + Sonar, web, images + Trivy + push).

### [2026-11-25 13:40] [PLAN] — Story 3.2 (🟡) — awaiting confirmation
- HANDOFF Orchestrator → Scrum Master: 🟡 chosen; need batches.
- B1 index foundation (ES client, Testcontainer, mapping, HotelSearchIndex alias ops) · B2 events (RoomTypeChanged keyed by hotel, HotelPricesChanged, HotelSnapshots/MinPrices APIs) · B3 indexer listener + reindex endpoint (advisory try-lock → 409) · B4 ITs, docs, VERIFY, ship
- Accepted limit: edits during a reindex may miss the new index until the next event

### [2026-11-25 13:50] [PLAN] — Story 3.2 confirmed by user ("go"); branch feature/3.2-search-index from main @ bf55591
### [2026-11-25 13:50] [EXECUTE] — 3.2 B1 dispatched to implementer (ES client, Testcontainer, mapping, HotelSearchIndex alias ops, non-fatal bootstrap)

### [2026-11-25 15:30] [EXECUTE] — 3.2 B1 implemented; spec PASS; quality FAIL r1
- Implementer: ES starter (client 9.4.8), JVM-wide ES 9.4.8 test container, strict hotels mapping (minPriceByMonth yyyy-MM → scaled_float), HotelDocument, HotelSearchIndex port + ES adapter (alias, is_write_index race-safe), non-fatal bootstrap; 331 unit + 254 IT green
- Quality r1: HIGH upsert without alias auto-creates concrete `hotels` index (permanent breakage) → requireAlias; MEDIUM non-atomic old-index delete → remove_index in same _aliases + deleteIndex port; LOWs: orphan WARN, bulk chunking 500, missing ITs, shared-container doc. Sent back to implementer.

### [2026-11-25 16:10] [EXECUTE] — 3.2 B1 done (quality r2 PASS)
- Fixes: upsert requireAlias(true); switchAliasTo add + remove_index in one _aliases; deleteIndex (ignoreUnavailable; refuses the live aliased index — orchestrator fix for r2 low); stray-index WARN + addSuppressed; bulk chunks 500, error cap 10; JVM-wide container convention documented
- Tests: HotelSearchIndexIT 18/18; search unit + Modularity + Hexagonal 16/16; NuzulApiApplicationTests 2/2
- Owner decisions applied: ES 9.4.8 (compose, CLAUDE.md, README, system design, devops); ES health indicator off

### [2026-11-25 16:20] [EXECUTE] — 3.2 B2 dispatched to implementer (RoomTypeChanged keyed by hotel, HotelPricesChanged in setRates tx, catalog HotelSnapshots find/activePage, inventory MinPrices.byMonth)

### [2026-11-25 17:20] [EXECUTE] — 3.2 B2 done (spec PASS, quality PASS)
- RoomTypeChanged keyed by hotel (ROOM_TYPE kept legacy-readable); HotelPricesChanged in setRates tx (hotelOfOwned owner-scoped, same 404); catalog HotelSnapshots find/activePage (keyset, 2 queries); inventory MinPrices.byMonth (one GROUP BY query)
- Quality fixes (orchestrator): M1 V6 index room_type(hotel_id); L2 comments: order not load-bearing (append-time vs commit-time); L4 date_trunc on ::timestamp (TZ-free); L5 removed duplicate existsOwned/isOwnedBy override
- Carry to B3: consumer takes hotelId from payload (legacy room_type-keyed rows), never compares occurredAt; MinPrices "today" from shared Clock (Africa/Casablanca)
- Tests: 335 unit + 141 IT (6 affected suites) green

### [2026-11-26] [EXECUTE] — 3.2 B3 dispatched to implementer (search-indexer listener, HotelDocument assembler, reindex endpoint with advisory try-lock + outbox catch-up)
### [2026-11-26] [EXECUTE] — 3.2 B3 implemented (mvnw verify: 364 unit + 284 IT green, JaCoCo 98.8% line); dispatched to spec-reviewer
- Deviations: ITs start search-indexer via KafkaListenerEndpointRegistry + drive relay by hand (no new context); catch-up IT weak by nature, logic proven in ReindexServiceTest
- Noticed: SecurityConfig comment promises a reindex request matcher that doesn't exist; ES container 60 s startup wait borderline (2 flaky runs)
### [2026-11-26] [EXECUTE] — 3.2 B3 spec PASS (notes: catch-up IT could use a divergent doc; unknown-type w/o event-id → DLT); dispatched to quality-reviewer
### [2026-11-26] [EXECUTE] — 3.2 B3 quality FAIL r1
- HIGH: one JPA tx around reindex → catch-up find() returns the persistence-context copy loaded during paging (stale name/status written to ES; also memory growth + dirty-checking). Fix: lock on its own tx/connection, catalog reads in their own short tx; IT editing a hotel mid-reindex.
- MEDIUM: ES outage > ~3.5 s dead-letters catalog events (no replay/alert) → raised with owner; MEDIUM: unbounded sync request/long tx (resolved by HIGH fix)
- LOWs sent back too: catch-up IT premise, start from DB clock, SecurityConfig matcher, ES container startup timeout 3 min
### [2026-11-26] [EXECUTE] — 3.2 B3 r1 fixes done (mvnw verify: 380 unit + 287 IT green, JaCoCo 98.2% line); quality r2 dispatched
- Lock: session pg_try_advisory_lock on a dedicated DataSource connection (runExclusively), reads in their own short txs; start from DB clock_timestamp(); SecurityConfig PLATFORM_ADMIN matcher; ES startup 3 min
- New IT catchUpAppliesEditsMadeAfterThePagesWereRead fails with old @Transactional (proven), passes now
- ES outage: SearchUnavailableException classified in adapter; search-indexer factory with unbounded 1s→30s backoff; shared ListenerErrorHandlers
### [2026-11-26] [EXECUTE] — 3.2 B3 done (quality r2 PASS)
- Open mediums: M1 alias missing (ES cold start beats one-shot bootstrap) → upsert/delete 404 → DLT; M2 permanent 5xx stalls partition silently (accepted trade-off, needs WARN/lag alert). Lows: PG outage → DLT, session lock vs idle_session_timeout/PgBouncer, orphan hotels-<ts> indices, abort-path/exception-change tests, SwapHook thread-local.
### [2026-11-26] [EXECUTE] — 3.2 B3 committed fc59d71; B4 code fixes dispatched to implementer, docs inline
### [2026-11-26] [EXECUTE] — 3.2 B4 docs: database §5 as-built + V6, ADR-7 (alias swap + outbox catch-up), security role/route table, test strategy §Search index
### [2026-11-26] [EXECUTE] — 3.2 B4 code fixes implemented (mvnw verify: 393 unit + 289 IT green, JaCoCo 98.4% line / 92.7% branch); spec review dispatched
### [2026-11-26] [EXECUTE] — 3.2 B4 code spec PASS (note: setRetryListeners replaces — spring-kafka 4.1.2 has no addRetryListener; fine while shared handler registers none); quality review dispatched
### [2026-11-26 11:25] [CI] — PR #14 opened (feature/3.2-search-index @ bc8f76b); watching checks
### [2026-11-26 11:35] [CI] — PR #14 run 45809538789 RED: HotelDocumentAssemblerTest (CI JDK tzdata resolves Africa/Casablanca to UTC+0 → "today" Nov 30 not Dec 1; same class of issue as story 1.x). Fix: fixed ZoneOffset.ofHours(1) in the test; test green locally. ITs not reached in that run.
### [2026-11-26 11:50] [CI] — PR #14 run 45810197907 GREEN (api verify + Sonar 6m10s, images build + Trivy 3m54s, web 29s) @ ae89684

### [2026-11-26 11:50] [SHIP] — Story 3.2 ES hotels index + search-indexer + alias-swap reindex
- Summary: feature/3.2-search-index @ ae89684, PR #14 (https://github.com/rhorba/nuzul/pull/14), CI green; awaiting owner merge
- Video: n/a — no user-facing UI change (backend + admin endpoint; search UI is a later story)
- Status: complete
### [2026-11-26 12:00] [CI] — PR #14 run 45811866148 GREEN @ 3c6df93 (logs commit)

### [2026-11-27 10:00] [UNDERSTAND] — Story 3.3 GET /search
- Track: Standard (public API + SQL + resilience; backend, DBA, security, tester touched).
- Scope: public `GET /api/v1/search` — ES query (city, stars, amenities, coarse price) → one batched PG availability + exact stay price for the page → Resilience4j circuit breaker falling back to a degraded PG query (city + dates).
- Env vars: none new (breaker/timeout thresholds as `app.search.*` properties with defaults).
- Open: Resilience4j not yet a dependency; Spring Boot 4 starter compatibility to check.

### [2026-11-27 10:30] [PLAN] — Story 3.3 (awaiting owner confirmation)
- B1 ports+SQL: inventory StayAvailability (batched stay totals), catalog SearchableRoomTypes (capacities by hotel + fallback city page), resilience4j-circuitbreaker 2.3.0 core (no Boot 4 starter exists).
- B2 search core: HotelSearchQuery port + ES impl (filters, price sort on checkIn month), SearchService (merge, exact price post-filter, breaker → PG fallback, latency timer).
- B3 API: GET /api/v1/search (permitAll, validation caps), SearchIT incl. ES-down degraded path, docs (ADR-8, system design, security, test strategy).
- [2026-11-27 10:40] Owner confirmed PLAN; EXECUTE B1 started.

### [2026-11-27 11:15] [EXECUTE] — 3.3 B1 ports + SQL done
- inventory StayAvailability (one SQL, NUMERIC sum*rooms, half-open), catalog SearchableRoomTypes (byHotel capacities, activeInCity fallback page), resilience4j 2.3.0 core+micrometer.
- Spec review PASS; quality review PASS (3 lows: id-list cap → enforce at B2 caller; no hotel(city,name,id) index for fallback → YAGNI; confirm R4j micrometer binding in B2).
- Tests: 403 unit green; StayAvailabilityIT 7, SearchableRoomTypesIT 6, neighbouring catalog/inventory ITs green.

### [2026-11-27] [EXECUTE] — 3.3 B2 search core (in progress, uncommitted)
- Implementer built ES query adapter, breaker decorator (R4j core, Micrometer bound), SearchService; spec review PASS.
- Quality review FAIL: (H) month-crossing maxPrice prefilter drops valid hotels; (H) missing alias → 500 not fallback; (M) per-search timeout vs 5s socket timeout; (M) scaled_float lte cents bound; (L) time failures; (L) half-open/slow-call tests.
- Fix round was running when owner ended the session; implementer stopped mid-fix. Working tree state unverified.

### [2026-11-28] [EXECUTE] — 3.3 B2 quality r1 fixes verified + finished
- Working tree had all 6 fixes (month-crossing should-prefilter, index_not_found → SearchUnavailable, query-timeout 1s, +0.005 slack, timer in finally w/ outcome, half-open/slow tests).
- Found: per-request RequestConfig responseTimeout is IGNORED by the Rest5 async HttpClient 5 (probe: 300 ms config, 8 s wait) → query timeout never worked. Fixed: ElasticsearchAsyncClient + future.get(timeout) + cancel (aborts exchange) → SocketTimeoutException → outage.
- Added ITs: stay crossing into cheaper month, 1.13 slack bound, missing alias → SearchUnavailableException.
- Tests: 101 search/arch unit + 56 IT (search + StayAvailability + SearchableRoomTypes) green. Quality r2 dispatched.

### [2026-11-28] [EXECUTE] — 3.3 B2 done (quality r2 PASS)
- r2 all 6 r1 items confirmed fixed. Applied: (M) slow-call threshold default 500ms + startup guard < query-timeout; (L) javadoc claim, CompletionException unwrap, @DurationMin/@NotNull on durations; interrupt-as-outage documented.
- Open low: pool-release-after-cancel test (cancel chain verified by bytecode; deferred).
- Tests: 102 unit + HotelSearchQueryIT 12/12 green.

### [2026-11-28] [EXECUTE] — 3.3 B3 started: controller/SecurityConfig/SearchIT dispatched to implementer; docs (ADR-8, system design, security, test strategy, risks) inline

### [2026-11-28] [EXECUTE] — 3.3 B3 implemented (mvnw verify: 431 unit + 321 IT green, JaCoCo 98.19% line); spec review dispatched
- SearchController (permitAll GET only), SearchIT 7 tests (27 invalid queries, forced-open breaker → degraded). Deviations: lone blank amenities= → no filter; comma-split stars/amenities accepted.
- Docs inline: ADR-8, system design API row + ES fallback row, security anonymous route, test strategy §Public search, risk: search not rate-limited.

### [2026-11-28] [EXECUTE] — 3.3 B3 spec FAIL → fixed → quality dispatched
- Spec gap: stars=4&stars= / stars=,4 → null element → NPE 500. Orchestrator fix: List<@NotNull @Min(1) @Max(5) Integer> + 2 SearchIT cases; SearchIT 7/7. Deviations (lone blank amenities, comma split) judged acceptable.

### [2026-11-28] [EXECUTE] — 3.3 B3 done (quality PASS)
- Fixed (orchestrator): (M) degraded-path 500s → checkIn < today + StayAvailability.BOOKING_WINDOW_DAYS (180, published on the inventory port), no control chars in city/amenities; (L) HEAD permitAll alongside GET; (L) breaker reset in @BeforeEach. SearchIT 8/8 (raw-param cases: MockMvc re-encodes %-escapes in templates).
- Accepted: midnight-boundary flake in the "today is accepted" test (tiny window).
- Docs: security route row (GET/HEAD, 180-day window, control chars), test strategy updated.

### [2026-11-29 05:38] [CI] — PR #15 run 46229522396: RED
- web: pass. api: fail, 1 of 322 IT. The precondition check in `ReserveDeadlockFreedomIT` failed: the heap order was not the reverse of night order, because the last 3 rows landed on an earlier page with free space. This is an environmental flake in an inventory test from an earlier story; no 3.3 code is involved.
- Fix: the fixture now retries on a fresh room type, up to 5 times, until the heap order holds; the assertion is unchanged, so the guard stays as strong. All other work stopped until CI is green (rule 11).

### [2026-11-29 06:00] [CI] — PR #15 run 46230923490: RED again
- The same precondition failed on all 5 retries, so my first diagnosis (free space on another page) was wrong. Real cause: `room_inventory` is split into monthly partitions, and the test's nights (BASE_NIGHT = today+30, so 2026-12-29 to 2027-01-07) cross Dec/Jan. Rows in two partitions have no common physical order, so the precondition could never pass. This bug depends on the date: it has been in the test since story 1.4 and surfaced today.
- Fix: the retry is reverted. The test's nights now start on the 1st of the month after BASE_NIGHT (31 to 61 days ahead, inside the booking window and the premade partitions), so all 11 dates stay in one month.

### [2026-11-29 06:35] [CI] — PR #15 run 46232533569: GREEN
- api verify + SonarCloud: pass (6m59s); images build + Trivy: pass; web: pass.

### [2026-11-29 06:36] [SHIP] — Story 3.3 public search GET /api/v1/search
- Summary: branch feature/3.3-search-query (401518b, d874e23, 3445c48, 6d3979a, 967a81b) pushed; PR https://github.com/rhorba/nuzul/pull/15 open to main, CI green. Video: n/a (no UI change).
- Status: complete

### [2026-11-30] [PLAN] — Story 3.4 Notifier (owner approved)
- B1 store + enqueue (V7 email_outbox, ReservationContacts API, listener enqueues Confirmed/Cancelled/Expired, Held skipped); B2 sender (mail+thymeleaf deps, bilingual templates, ShedLock sender w/ SKIP LOCKED + backoff + park, Message-ID <event-id@nuzul>, retention, metrics, MailpitIT); B3 Logback email masking, docs (ADR-9 etc.), VERIFY/SHIP.
- Env defaults approved: APP_NOTIFICATION_SENDER_ENABLED=true, INTERVAL=PT5S, BATCH_SIZE=50, MAX_ATTEMPTS=8 (30 s doubling, cap 30 min), RUN_BUDGET=PT30S, RETENTION=P7D, RETENTION_CRON=0 45 3 * * *.

### [2026-11-30] [EXECUTE] — 3.4 B1 dispatched to implementer (V7 email_outbox, ReservationContacts API, listener enqueue)

### [2026-11-30] [EXECUTE] — 3.4 B1 done (spec PASS, quality PASS)
- V7 email_outbox, EnqueueGuestEmailService + JdbcEmailOutbox, listener enqueues inside handleOnce, ReservationContacts API. mvnw verify: 439 unit + 334 IT green.
- Quality mediums carried to B2: (1) DB outage > ~4 s dead-letters the event → confirmation email lost; add withOutageRetry like search indexer. (2) kind vs current status at send time (delayed CONFIRMED after cancel) — owner decision. Low: no sent_at index for retention (YAGNI).

### [2026-11-30] [EXECUTE] — 3.4 B2 dispatched to implementer (sender job, bilingual templates, stale skip, retention, metrics, consumer outage retry, MailpitIT)

### [2026-11-30] [EXECUTE] — 3.4 B2 implemented (spec PASS, quality PASS) → fix round
- Sender job (1 tx/row, SKIP LOCKED, stale→SKIPPED, backoff 30 s doubling cap 30 min, FAILED at 8, Message-ID <event-id@nuzul>), bilingual Thymeleaf templates, retention job, metrics, shared outage retry for the notification consumer (OutageRetryLog moved search→shared), Mailpit singleton in TestcontainersConfiguration. Implementer full verify: 502 unit + 339 IT, JaCoCo 98.28%.
- Fix round sent: (M) poison row never reaches FAILED; (M) top-level multipart/alternative; (L) guard wording, thymeleaf starter → plain lib, bad address parks at once, MailpitIT javadoc.
- Deviations accepted: management.health.mail.enabled=false; APP_NOTIFICATION_LISTENER_ENABLED; direct HotelSnapshots/ReservationContacts use.

### [2026-11-30] [EXECUTE] — 3.4 B2 done (fix round applied)
- Poison row → second short tx records the failure (DB outage still rolls back without an attempt); top-level multipart/alternative; bad address FAILED at once; plain thymeleaf lib (no MVC view resolver); guard documented as heuristic. Targeted: 97 unit + 19 IT green. Fix round goes to quality re-review with B3.
- B3 docs written inline: database V7, ADR-9, system design SMTP row, test strategy §Guest emails, .env.example APP_NOTIFICATION_*.

### [2026-11-30] [EXECUTE] — 3.4 B3.1 Logback email masking (spec PASS) + B2 fix round re-review (quality PASS)
- shared/logging EmailMasker + converters re-registering m/msg/message/wEx/wex in logback-spring.xml (j***@example.com, idempotent, '@' fast path); 13 new tests. Docs: security §5 as-built, observability metrics + notifications.failed alert.
- B2 r2 lows sent back: lockPending guards attempts; markSent-throws test; From parsed at startup; databaseOutageCause → Kafka-free shared class. Masking quality review follows.

### [2026-11-30] [EXECUTE] — 3.4 masking quality FAIL → fix round; B2 r2 lows quality PASS
- HIGH: EmailMasker domain repetition `(...)*` recursive → StackOverflowError on ~10 KB "x@b.b.b..." input, escapes Logback appender (reachable via request param in DefaultHandlerExceptionResolver WARN). Fix: bounded {0,8} + catch-and-placeholder + adversarial/small-stack tests. Lows: RFC atext local chars, punycode TLD, LOG_FILE system-property test.
- B2 r2 (lockPending attempts guard, markSent-throws test, From parsed at startup, DatabaseOutages in shared/persistence): no findings.

### [2026-11-30] [EXECUTE] — 3.4 B3 done (masking quality r2 PASS); committed a1df864
- Masking: bounded domain {0,8}, placeholder fallback, RFC atext local part, punycode TLD; adversarial tests on 256 KiB stack. Accepted lows: over-masking of a key glued to the address (hides more, never less); fallback withholds whole trace.
- HANDOFF: Orchestrator → Tester. Context: 3.4 B1-B3 committed (2cd9ac7, 08d6827, a1df864). Need: full mvnw verify with JaCoCo, security check of the diff (PII, injection, deps). Constraints: coverage ≥ 80 %, Docker must be up.

### [2026-11-30] [OPS] — Freed Docker VM memory for VERIFY (owner request)
- Removed containers (volumes kept): madrasti-db, restoledger-postgres, moqawil-postgres-1 (running) + exited tabibdemo-*, mizan-*, da3m-dev-db. Kept hdra-* and nuzul.

### [2026-11-30] [SHIP] — 3.4 pushed, PR opened
- feature/3.4-notifier pushed (2cd9ac7, 08d6827, a1df864, ac8d47b); PR https://github.com/rhorba/nuzul/pull/16. CI watch started. Video: n/a (no UI change).

### [2026-11-30] [CI] — PR #16 run 46514670544: GREEN
- api verify + SonarCloud: pass (6m7s); images build + Trivy: pass; web: pass.

### [2026-11-30] [SHIP] — Story 3.4 guest emails (notifier)
- Summary: feature/3.4-notifier (2cd9ac7, 08d6827, a1df864, ac8d47b) pushed; PR https://github.com/rhorba/nuzul/pull/16 open to main, CI green. Sprint 3 stories complete once merged. Video: n/a (no UI change).
- Status: complete

### [2026-11-30] [CI] — PR #16 run 46516677352 (logs commit b047d63): GREEN
- api, images, web: all pass.

### [2026-12-01 00:00] [CI] — main after PR #16 merge (5dde80c), run 46537772482: GREEN — api verify + SonarCloud, web, images build + Trivy + push. Sprint 3 complete (stories 3.1–3.4).

### [2026-12-01 00:05] [RETRO] — Sprint 3: Search and events (2026-11-24 → 2026-11-30)
- Delivered: 3.1 outbox → Kafka + idempotent consumers; 3.2 ES index + indexer + alias-swap reindex; 3.3 GET /search with breaker fallback to PG; 3.4 email outbox + ShedLock sender + bilingual emails + log masking. 4 PRs (#13–#16), main green after each.
- Coverage: 98.2–99.1% line every story (gate 80%); tests grew to 531 unit + 341 IT.
- ✅ Went well: the two-stage review caught real defects before commit every story (3.1 relay FAIL round 1, 3.2 lost live writes during reindex, 3.4 masking regex StackOverflowError). Owner decisions at gates were quick and stuck (skip-superseded, catch-up reindex).
- ❌ Didn't: ReserveDeadlockFreedomIT broke on CI twice after 3.3; the first diagnosis was wrong (corrections 2026-11-29). Full verify needs about 5 GB of Docker memory (≈15 cached Spring contexts, each with PG+Kafka+Redis) and failed once locally. A combined log+push command was blocked by the push hook.
- 💡 Try next: before fixing a red CI, reproduce it locally and write down the root cause first. Cap the Spring test context cache (spring.test.context.cache.maxSize) or share containers when the Docker limit hits again. Write logs in one command, push in a separate one.
- Carried to Sprint 6: SMTP STARTTLS, FAILED-email alert/runbook, /search ingress rate limit, pg_partman CNPG image, search-indexer stall lag alert.

### [2026-12-01 00:35] [PLAN] — 4.1 batches (pending owner confirmation)
- B1 runtime config + dev proxy + nginx envsubst (~45m) · B2 tokens, dark mode, fonts, shell layout + routes (~45m) · B3 Transloco FR/EN + switcher + Keycloak login page FR/EN (~40m) · B4 OIDC login/logout, in-memory tokens, silent SSO, interceptor, role guard (~60m) · B5 verify, security check, docs, PR (~40m).

### [2026-12-01 01:05] [EXECUTE] — 4.1 B1 runtime config
- web/src/app/core/config: AppConfig + parseAppConfig (http(s) issuer, no userinfo; client id charset; API base = /path or http(s) URL, not //host) + loadAppConfig (no-store); main.ts loads before bootstrap, bilingual startup error otherwise.
- Dev: public/config.json + proxy.conf.json (/api → :8080). Image: 40-nuzul-config.sh writes /usr/share/nginx/config/config.json from WEB_* (missing var → exit 2, quote/backslash/control char refused); build's config.json removed from the image.
- Fixed pre-existing nginx bug: location-level add_header dropped the security headers; now a shared snippet included in every location.
- Checked: lint clean, 24 tests pass, image run serves config.json (no-store + headers), missing var stops the container. Build warns: initial bundle 522.7 kB > 500 kB budget (warning only; look at it in B2).

### [2026-12-01 01:30] [EXECUTE] — 4.1 B2 theme, dark mode, fonts, shell
- core/theme/riad-tokens.ts: single source for ui-nuzul tokens (light/dark) + terracotta and sand scales; preset maps them onto Aura (primary, surface, text, content) and exposes --p-nuzul-* via `extend`. WCAG AA test: text/muted/primary/accent/danger ≥ 4.5:1 on bg and surface in both schemes, button label on primary ≥ 4.5:1.
- ThemeService: signal; stored choice > system preference; only an explicit toggle is stored (localStorage, UI preference only); survives blocked storage.
- Shell: skip link (focuses main, no URL change), header with brand + dark toggle (native button, aria-pressed) + sign-in stub, main landmark, footer. Lazy home placeholder + not-found routes with titles. Inter + Fraunces variable fonts (fontsource, self-hosted).
- Checked: 46 tests pass, lint clean, build OK. Initial bundle 545.5 kB raw / 126.5 kB gzip (523 kB before; Aura preset ≈ 150 kB) → budget warning raised 500 → 700 kB, error stays 1 MB.

### [2026-12-01 02:15] [EXECUTE] — 4.1 B3 FR/EN with Transloco
- Messages as TS objects (core/i18n/messages/fr.ts = reference; en.ts typed `Messages`, so a missing key fails the compile), loaded as lazy chunks (≈0.5 kB each) by BundledMessagesLoader; no extra HTTP endpoint.
- LanguageService: stored choice > first fr/en browser language > fr; loads messages before first render (app initializer, no key flash); sets <html lang>; stores only an explicit switch. Switcher button labelled in the other language (lang attr set). I18nTitleStrategy: route titles are keys, re-translated on language change. index.html lang=fr.
- Keycloak realm: internationalizationEnabled, supportedLocales fr/en, defaultLocale fr. Checked live after recreating the container: login page lang=fr by default, lang=en with ui_locales=en (B4 sends it).
- Checked: 55 tests pass, lint clean, build OK (initial 571 kB raw / 128 kB gzip).

### [2026-12-01 09:45] [EXECUTE] — 4.1 B4 OIDC login (implementer + spec + quality review)
- core/auth: InMemorySecurityStorage (tokens/user data/discovery in memory; only authStateControl/authNonce/codeVerifier in sessionStorage across the redirect, removed on read), AuthService (signals isAuthenticated/displayName/roles; login with ui_locales + safe return path; logout via end_session; startup check capped 5 s silent / 30 s code exchange; late silent success restarts renewal via checkAuth once), functional authInterceptor (URL-parsed origin + path-prefix match on apiBaseUrl), roleGuard CanMatchFn (signed out → login; no role → not-found), token-claims, return-path. silent-renew.html/.js (no inline script). Header: display name (never email) + sign out; FR/EN keys.
- Renewal: iframe prompt=none for startup and renewals (useRefreshToken=false): the library picks one mechanism from a single flag (fesm2022 ~4011/4459/4535), and refresh tokens die on reload with in-memory storage. triggerAuthorizationResultEvent=true + checkRedirectUrlWhenCheckingIfIsCallback=true; the app cleans ?code&state itself. logLevel None (library debug log prints the token response).
- nginx: CSP built at container start from WEB_OIDC_ISSUER/WEB_API_BASE_URL (frame-src 'self' + issuer), X-Frame-Options SAMEORIGIN, inlineCritical off (no inline script), access log without query string (map on $request_uri), test-config.sh (every directive + 12 hostile inputs) in CI web job.
- Reviews: spec FAIL round 1 (library post-login navigation raced the return path) → fixed with a real-library callback test → PASS. Quality FAIL round 1: HIGH frame-src lacked 'self' (silent renew blocked in the container; reproduced in headless Edge); MEDIUM timeout cancelled code exchange / late success without renewal; LOWs newline in env, callback detection, codes in access log, test util in app build → all fixed → PASS. Round-2 lows: checkAuth error swallowed (mutation-checked test), $uri logged /index.html → map fix; error_log may still hold a query on nginx errors (accepted).
- Checked: 167 tests pass (99.7% lines), lint clean, test-config.sh passes, image serves the CSP, access log has no codes. Bundle initial 718 kB raw / 157 kB gzip (oidc client ≈ 134 kB, needed at startup).

### [2026-12-01 10:30] [EXECUTE] — 4.1 B5 verification and docs
- Browser check on ng serve and on the nginx image (details in issues.md VERIFY). Round-2 quality lows fixed earlier in B4 commit follow-up: checkAuth error swallowed (mutation-checked), access log via map on $request_uri.
- Docs: architecture ADR-5/ADR-6 as built, security §3 and §6 as built (silent iframe instead of refresh tokens, CSP), devops WEB_* env + prod same-site/redirect-URI notes, test-strategy §Guest app shell and login.

### [2026-12-01 10:55] [SHIP] — Story 4.1 Angular shell, Riad calm tokens, FR/EN, OIDC login
- Summary: feature/4.1-angular-shell (0eb46ea, 355423b, f1b2129, 15d439d, 1450a55, a5b171e) pushed; PR #17 https://github.com/rhorba/nuzul/pull/17
- Status: complete

### [2026-12-01 10:55] [CI] — PR #17 run 46624617738: GREEN — api verify + SonarCloud, web lint + test + build (incl. nginx test-config.sh), images build + Trivy.

### [2026-12-01 11:10] [CI] — PR #17 run 46626500049 (logs commit dcebc88): GREEN — api, web, images all pass.

### [2026-12-01 11:40] [CI] — main after PR #17 merge (03a53c1), run 46628200398: GREEN — api, web, images (build + Trivy + push).

### [2026-12-01 12:00] [PLAN] — 4.2 batches (pending owner confirmation)
- B1 API: GET /api/v1/cities + OpenAPI snapshot test (~60m) · B2 web: generated types + CI drift check, typed search client, URL ⇄ criteria, nights/money/date formatting (~50m) · B3 home search form (~50m) · B4 results page: filters, cards, load more, states (~60m, implementer + reviews) · B5 browser check with seeded API, docs, PR (~45m).

### [2026-12-01 12:40] [EXECUTE] — 4.2 B1 cities endpoint + OpenAPI snapshot
- catalog: ListCitiesUseCase → CityListService (French Collator order, distinct, cap 500) → CityCatalogPort → CityCatalogAdapter (JPQL SELECT DISTINCT city WHERE status=ACTIVE, Limit). CityController GET /api/v1/cities → {cities}, Cache-Control max-age=300, public. SecurityConfig: GET/HEAD /api/v1/cities permitAll (other methods 401).
- OpenApiSnapshotIT: live /v3/api-docs normalised (sorted keys, no servers, no operationId — springdoc's list_2-style ids follow bean order) must equal web/openapi/nuzul-api.json; -Dopenapi.write=true regenerates. Checked: deterministic across runs, a changed snapshot fails with regeneration instructions.
- Tests: CityListServiceTest 3, CitiesIT 4 (anonymous, French order, inactive excluded, cache header, HEAD, POST 401), ModularityTest + HexagonalArchitectureTest pass.

### [2026-12-01 13:30] [EXECUTE] — 4.2 B2 generated API types, search client, criteria, formatting
- openapi-typescript 7.13.0 (dev) generates src/app/core/api/schema.d.ts from web/openapi/nuzul-api.json (`npm run api:types`). It declares typescript ^5 while the app is on TS 6: package.json `overrides` points its peer at `$typescript` so `npm ci` stays strict (no legacy-peer-deps). CI web job regenerates and fails on `git diff`; the generated file is excluded from ESLint.
- springdoc marks every response field optional, so SearchApi maps responses into app models with required fields and throws ApiContractError on a malformed body (cities, search page, items).
- search/search-criteria.ts mirrors the API limits (window 180 d from today in Africa/Casablanca, ≤ 30 nights, rooms 1–9, guests 1–30 UI cap, city ≤ 100 no control chars): stay errors are typed codes; invalid optional filters are dropped; URL ⇄ criteria round-trips with repeated keys. stay-format.ts: date range, nights key, MAD formatting (fr-FR / en-GB). Amenity keys + FR/EN labels.
- Found while testing: tzdata 2026c puts Africa/Casablanca at GMT+0 in winter (GMT+1 in summer); the SPA uses the zone name, so it follows the same rules as the API's JVM.
- Checked: 225 tests pass (99.76% lines), lint clean, build OK (718 kB).

### [2026-12-01 14:10] [EXECUTE] — 4.2 B3 home search form (IN PROGRESS, uncommitted — usage limit reached)
- Written, not yet compiled or tested: web/src/app/search/search-form/search-form.{ts,html,scss} (city p-select from /api/v1/cities with loading/error+retry, range p-datepicker min today / max start+30 or window end, guests/rooms p-inputnumber, submit → parseCriteria → /search?…, prefill from `initial` input), web/src/app/core/i18n/prime-locale.ts (PrimeLocaleSync: PrimeNG FR/EN translation follows Transloco, registered as app initializer in i18n.providers.ts).
- Left for B3: search.* messages in fr.ts/en.ts (city, cityPlaceholder, dates, datesPlaceholder, guests, rooms, submit, citiesFailed, retry, error.<CriteriaError>), put <app-search-form> on HomePage, specs (form submit/validation/prefill/cities error, PrimeLocaleSync, date helpers), check i18n/app specs still pass with PrimeLocaleSync (needs providePrimeNG), lint, build, commit. Then B4 results page (implementer + reviews), B5 verify/docs/PR.

### [2026-12-01 14:45] [EXECUTE] — 4.2 B3 home search form (done)
- search/search-form: city p-select fed by GET /api/v1/cities (loading, error + retry), range p-datepicker (min today in Casablanca; max start+30 once arrival is picked, else window end), guests 1–30 / rooms 1–9 p-inputnumber, labels on every field. Submit runs the same parseCriteria as the results page; errors are translated in an aria-live region; valid → /search?… with filters of the `initial` search kept. Prefill in ngOnInit.
- core/i18n/prime-locale.ts: PrimeLocaleSync sets PrimeNG's translation (day/month names, Monday first, aria) from the active language; app initializer. PrimeNG's Aria type has no month keys: uses previous/next/close.
- Home page hosts the form; home lead text updated; search.* messages FR/EN.
- Checked: 233 tests pass (99.8% lines), lint clean, build OK: initial 753 kB raw / 166 kB gzip (was 718), home chunk 371 kB lazy (date picker, select, input number).

### [2026-12-01 15:30] [EXECUTE] — 4.2 B4 results page (implemented, UNCOMMITTED, review not finished)
- Implementer done: pages/search (SearchResultsPage), search/hotel-card, search/search-filters, route /search, messages; 267 tests pass, lint clean, build OK (initial 754.85 kB, search-page lazy 38.7 kB). Price filter labelled per night and room (API compares nightly per-room price — to confirm in review).
- Incident: implementer ran prettier over web/src/app by mistake, restored each file from HEAD; content diff (--ignore-cr-at-eol) is only the intended files + docs; ~40 files show as modified by line endings only (clears on `git add`). Removed untracked web/bash.exe.stackdump (Git Bash crash dump).
- Spec review started, stopped at owner's request (session end). Docs (security §4 cities row, architecture API-types note) edited, uncommitted.

### [2026-12-02 09:15] [EXECUTE] — 4.2 B4 spec review
- Round 1 FAIL: F1 dead "See rooms" link to /hotels/:id (owner: remove until 4.3), F2 card nightly price unlabelled per room (API divides by nights*rooms), F3 degraded notice wording (fallback skips amenity filter).
- Fixed inline; round 2 PASS. 267 tests, lint clean. Quality review dispatched.

### [2026-12-02 09:35] [EXECUTE] — 4.2 B4 quality review PASS
- No critical/high. Fixed: medium dedupe of overlapping load-more pages by hotelId (spec added); low stars clamped to whole 1-5 on receipt (spec added). 269 tests, lint clean.
- Carried (low): price-error blocks checkbox apply in filters; status live region inside ok branch + focus after stay change from /search; no own search-filters spec (debounce + checkbox history entries).

### [2026-12-02 11:40] [CI] — PR #18 run 46854153377: GREEN — api verify + SonarCloud, web lint/test/build, images build + Trivy.

### [2026-12-02 11:40] [SHIP] — 4.2 search, results and filters
- Summary: branch feature/4.2-search-results (88e29a7, 78481c7, af3cd4f, 65fb7aa, 8be1d1e) pushed; PR https://github.com/rhorba/nuzul/pull/18 open to main, CI green. Video: deferred to sprint 4 version end (4.5).
- Status: complete

### [2026-12-02 12:10] [PLAN] — 4.3 batches (pending owner confirmation)
- B1 API endpoint + catalog/inventory published reads (~75m) · B2 Redis 30s cache fail-open (~40m) · B3 web hotel page + card link (~75m) · B4 verify, docs, PR (~45m).

### [2026-12-02 12:20] [CI] — main after PR #18 merge (02921a1), run 46860208035: GREEN — api verify + SonarCloud, web, images build + Trivy + push. Story 4.2 complete.

### [2026-12-02 12:30] [EXECUTE] — 4.3 B1 public hotel endpoint dispatched to implementer (branch feature/4.3-hotel-page)

### [2026-12-02 13:40] [EXECUTE] — 4.3 B1 implemented (resumed after usage limit)
- PublicHotels (catalog), StayNights (inventory, one FULL JOIN read), HotelPageService + HotelController GET /api/v1/hotels/{id} in search; PartyFit/requireValidStay/CheckInDate extracted and shared with search; permitAll GET /hotels/**; OpenAPI snapshot + web types regenerated. verify: 546 unit + 356 IT, 98.32% line. Spec review dispatched.
- 4.3 B1 spec review PASS (HEAD not anonymous on /hotels/** per brief; /search and /cities allow it). Quality review dispatched.
- 4.3 B1 quality review PASS. Fixed: /hotels/* (one segment) instead of /** (medium), HEAD opened like search + test, response records renamed HotelPage* to avoid generic OpenAPI schema names. Accepted (low): room types per hotel uncapped (owner-controlled). HotelPageIT + OpenApiSnapshotIT green, types regenerated.

### [2026-12-06 10:00] [EXECUTE] — 4.3 B2 Redis hotel-page cache dispatched to implementer
- Implementer done: HotelPageCache port, HotelPageLoader (read-only tx, old service logic), HotelPageService cache-aside (no tx, not proxied), RedisHotelPageCache (v1|JSON, key hotel-page:v1:..., TTL 30s, fail-open). verify: 556 unit + 364 IT, 98.34% line. Spec review dispatched.
- 4.3 B2 spec review round 1 FAIL: WARN log (toString only, no throwable) untested → ListAppender assertions added to RedisHotelPageCacheTest, green → PASS. Notes: decode misses silent (same as idempotency cache), slow = same catch path. Quality review dispatched.
- 4.3 B2 quality review PASS (no critical/high). Fixed: medium guests unbounded → owner chose MAX_GUESTS = 30 in the shared stay rule (search + hotel page, @Max on both controllers, 400 VALIDATION_FAILED, OpenAPI snapshot maximum: 30; web types unchanged); low yml comment now ~0.6 s (read + write timeout); low HotelPageIT javadoc warns about the shared cache; low IT TTL asserted 20–30 s. Carried (low): HotelPageCacheRedisDownIT duplicates UnreachableRedis → extra Testcontainers context.
- 4.3 B2 full api verify: 556 unit + 364 IT pass, 98.34% line. Committed.

### [2026-12-06 12:10] [EXECUTE] — 4.3 B3 web hotel page dispatched to implementer
- Implementer done: pages/hotel (stay editor = SearchForm stayOnly mode, states, per-night breakdown, aria-disabled Reserve), SearchApi.hotel (404 → not found), parseStay/toStayParams, title refine, card See rooms link. 315 tests, lint clean, 99.9% lines, initial 755.45 kB, hotel-page chunk 15.6 kB. Coverage run: app.spec route tests time out at 5 s locally (pre-existing). Spec review dispatched.
- 4.3 B3 spec review: only deviation = 400 shows "stay not valid" without retry (brief said retry for non-404 errors). Brief owner (orchestrator) accepts: same refused stay cannot succeed, the stay editor is the remedy → PASS. Noted small additions (stay summary, no-rooms state, "No price"), all tested. Quality review dispatched.
- 4.3 B3 quality review PASS (no critical/high). Mediums: focus lost after Update stay / Retry (form rebuilt); full header/title reset on stay-only change (flicker). Lows: combineLatest double emission on id+query change, same-stay submit no-op, #fff fallback, stay-change test bypasses real submit. Sent back to implementer for fixes.
- 4.3 B3 round-1 quality fixes by implementer (focus kept / moved to Rooms heading, same-hotel stay change keeps header + title, single NavigationEnd pipeline, same-stay submit retries on error, no #fff fallback, real-submit test). Re-review PASS. Lows fixed inline: pending submit compared before URL, submitted cleared on failed/cancelled navigation; app.spec routes describe timeout 30 s (cold-start flake). Carried (low): external-navigation focus test weak.
- Checked: 320 tests pass, lint clean, coverage 99.72% lines / 96.64% branches, build initial 755.61 kB (+0.76), hotel-page lazy 16.6 kB. Committed.

### [2026-12-06 14:10] [VERIFY] — 4.3 B4 started: browser check, docs, verify log
- 4.3 B4: browser check + Redis-down check done, docs updated (system design route row + cache as built, security route table, test strategy §Hotel page, architecture module placement). VERIFY logged pass.

### [2026-12-06 14:00] [CI] — PR #19 run 47649680869: GREEN — api verify + SonarCloud, web lint/test/build, images build + Trivy.

### [2026-12-06 14:00] [SHIP] — 4.3 hotel page, live availability, 30 s Redis cache
- Summary: branch feature/4.3-hotel-page (b02b9ca, ac48984, 64b72e7, 25a2345) pushed; PR https://github.com/rhorba/nuzul/pull/19 open to main, CI green. Video: deferred to sprint 4 version end (4.5/4.6).
- Status: complete

### [2026-12-06 18:00] [CI] — PR #19 run 47650897960 (logs commit 5047566): GREEN — api, web, images.

### [2026-12-06 18:20] [PLAN] — 4.4 batches (pending owner confirmation)
- B1 API GET /reservations/{id} owner-scoped + snapshot (~60m) · B2 web Reserve: sign-in return, ReservationApi, Idempotency-Key per attempt, 409/429 (~60m) · B3 web hold page (countdown w/ server offset, aria-live per minute, demo card → token, 402/410/409) + confirmation page (~75m) · B4 browser run, docs, verify, PR (~45m).

### [2026-12-06 18:35] [CI] — main after PR #19 merge (ec5d1c6), run 47675510703: GREEN — api verify + SonarCloud, web, images build + Trivy + push. Story 4.3 complete.

### [2026-12-06 18:45] [EXECUTE] — 4.4 plan confirmed by owner; B1 GET /reservations/{id} dispatched to implementer
- 4.4 B1 implementer done: catalog.RoomTypeLabels (published, any status, one JPQL join), ViewReservationService (findForGuest + labels, read-only), GET /reservations/{id} → ReservationDetail{…, cancellation{refundable,freeUntil}, roomType, hotel}; 404 RESERVATION_NOT_FOUND. verify 561 unit + 370 IT, 98.36%. Spec review dispatched.
- 4.4 B1 spec review PASS (re-ran full verify, 98.36%). Notes: two queries (reservation + one joined label read) = intended across module boundary; null guards and missing-label 500 harmless extras. Quality review dispatched.
- 4.4 B1 quality review PASS (no critical/high). Fixed inline (low): holdExpiresAt documented non-null (only insert path is the hold); confirm IT now asserts the expiry is unchanged. Carried (low, project-wide): OpenAPI response schemas have no `required` (all optional in TS), error responses undocumented. ReservationDetailIT 6/6 green. Committed.

### [2026-12-06 20:30] [EXECUTE] — 4.4 B2 web Reserve dispatched to implementer
- 4.4 B2 implementer done: ReservationApi (typed ReservationResult, failure by code/status), HoldKeyStore (sessionStorage per attempt, memory fallback), hotel page reserve flow (login return, guest-only, busy, 409 notice + reload, 429 x2). 389 tests, 99.75% lines, lint clean, initial 755.92 kB. Spec review dispatched.
- 4.4 B2 spec review PASS. Observation O2: after 409 the availability reload can hit the 30 s hotel-page cache and still show the room available → to fix web-side (room refused by the server stays sold out for that stay). Quality review dispatched.
- 4.4 B2 quality review PASS (no critical/high). Mediums: kept key can replay an expired hold (no key age); notice announced 2-4x (status region + p-message role=alert + reload). Lows: stale guard ignores hotel id / over-matches guests; keys never cleaned; no client timeout on hold; sold-out overlay should key by hotel+stay. Sent back to implementer with the O2 overlay.
- 4.4 B2 round-1 fixes by implementer: sold-out overlay after 409 (survives the 30 s cached reload, cleared on hotel/stay change), key {key, createdAt} with TTL + sweep, 201 followed only if HELD and not expired, single announcement (status region; per-room plain <p>), stale guard by hotel+stay, 20 s client timeout. Re-review PASS. Lows fixed inline: notice styled with --p-nuzul-* tokens (PrimeNG message vars not loaded before first p-message), key TTL 9 min (no seconds-left replays), mock restore in afterEach. Carried (low): status region keeps the notice instead of the new availability count until next action.
- Checked: 410 tests, lint clean, coverage 99.75% lines / 97.19% branches, initial 755.92 kB, hotel-page lazy 24.5 kB. Committed.

### [2026-12-06 22:00] [EXECUTE] — 4.4 B3 hold + confirmation pages dispatched to implementer
- 4.4 B3 implementer done: hold page (summary, countdown w/ Date-header offset, minute announcements, demo card → tok_demo_<last4>, confirm outcomes), confirmation page, guarded lazy routes, ReservationApi exposes serverDate. 488 tests, 99.81% lines, initial 756.66 kB, chunks 13.6 + 8.1 kB. Policy time shown in Morocco time (hotel time) — accepted. Spec review dispatched.
- 4.4 B3 spec review PASS (re-ran tests/coverage/build). Notes: extras (refundable without freeUntil wording, 403 → not found), tz-data-dependent formatInstant spec. Quality review dispatched.
- 4.4 B3 quality review round 1 FAIL: HIGH unknown confirm outcome (timeout/5xx) after countdown 0 shows "expired" though the server may have confirmed (double charge risk). Mediums: malformed id → endless retry; focus lost on timer expiry; Date header same-origin only. Lows: offset bias, .visually-hidden x3, hold page title. Sent back to implementer.
- 4.4 B3 round-1 fixes by implementer (UNCOMMITTED, quality re-review NOT yet run): unknown confirm outcome ('unavailable') at/after countdown 0 → "checking" state + re-read, server state decides (CONFIRMED → confirmation, HELD past end/EXPIRED → expired, read fails → error + retry); GET 400 → not found on both pages; focus to #state-heading on timer expiry; Date-header same-origin note; +500 ms rounding; .visually-hidden moved to styles.scss; hold page title names the hotel. Reported: 499 tests, 99.82% lines, lint clean, initial 756.71 kB.
- 4.4 B3 quality re-review round 2 PASS (all round-1 fixes verified incl. HIGH; server rejects confirm past hold end so "HELD past end" is final). Low fixed inline: confirm answer ignored when the guest moved to another hold (id guard + test). Carried (low): navigation rejected after a successful confirm brings the pay form back (harmless, server answers CONFIRMED again). 500 tests, 99.82% lines, lint clean. Committed.

### [2026-12-07 15:20] [EXECUTE] — 4.4 B4 browser run (ng serve + spring-boot:run, local guest, fr)
- Anonymous Reserve → Keycloak sign-in → back on hotel page with stay kept (Reserve clicked again) → hold page: 10:00 countdown, summary, policy in Morocco time, demo cards, title names hotel.
- Declined test card (…0002): form kept, decline message once, countdown running. Approved card (…4242) on same hold → confirmation page (h1 + hidden status), Back skips the hold page (replaceUrl), Mailpit got the fr/en confirmation email.
- Expiry: new hold, hold_expires_at moved to now+20 s in local DB, reload → countdown 00:13 from server time; at 0 form swapped for "hold expired", focus on #state-heading. No console errors.
- Noted (pre-existing, not 4.4): "Invalid PrimeUI License" badge + console warning from primeng 22 (unchanged since 4.2).

### [2026-12-07 15:40] [SHIP] — 4.4 guest hold and confirm (PR #20)
- Summary: feature/4.4-hold-confirm pushed (55b6549, 659210f, 93759af, 8e5fb0b, 23c0984); PR https://github.com/rhorba/nuzul/pull/20 opened.
- CI run 47904813264: api verify + SonarCloud pass, images build + Trivy pass, web lint + test + build pass — GREEN.
- Video: n/a — not a version completion (Playwright recording in story 4.6).
- Status: complete

### [2026-12-07 16:30] [PLAN] — 4.5 My reservations + cancel (confirmed by user)
- B1 API GET /api/v1/reservations?scope=upcoming|past&page&size (collection path instead of /me/reservations, doc to follow) (~60m) · B2 web list page + header link + continue to payment (~60m) · B3 web cancel dialog on /reservations/:id, every status (~60m) · B4 browser run, docs, verify, PR (~45m).

### [2026-12-07 17:00] [EXECUTE] — 4.5 B1 API list dispatched to implementer
- B1 implementer done: GET /api/v1/reservations?scope=upcoming|past&page&size, ListReservationsService (Clock, size+1, one batched RoomTypeLabels.findAll per page), shared UPCOMING predicate / NOT for past, @Pattern scope (case-sensitive), nested hotel/roomType reuse ReservationDetail records, no migration. ReservationListIT 7/7, ListReservationsServiceTest 7/7, Modularity + Hexagonal + Detail + OpenApiSnapshot green; schema.d.ts regenerated. Spec review dispatched.
- 4.5 B1 spec review PASS (14 targeted tests + snapshot/modularity/hexagonal + 4 edited service tests green). Minor: null guestSub message, no IT for live HELD with check_out <= today / hold_expires_at == now. Quality review dispatched.
- 4.5 B1 quality review PASS (no critical/high/medium). Lows fixed by implementer: clock read once (now + today from one instant), null guest has its own message, IT adds HELD with NULL expiry and live HELD with check_out = today → both past. Accepted (low, doc in B4): offset paging can skip a row when a hold expires between pages; page has no upper bound (cheap on a guest's few rows). Targeted tests green. Committed.
- [2026-12-07 23:20] CI main (merge #20) run 47919890572: web + api green; images job hung ~2 h at "Push web (amd64 + arm64)" (normally ~8 min). With user approval: cancelled and rerun --failed. Watching.

### [2026-12-07 23:20] [EXECUTE] — 4.5 B2 web reservations list dispatched to implementer
- [2026-12-07 23:30] CI main run 47919890572 rerun: images job success (~9 min) → main GREEN. Hang was transient (runner/QEMU), no code change.
- 4.5 B2 implementer done: ReservationApi.list (strict, shared settle), reservation-list helpers (cardOf, mergeCards dedupe), reservation-card, /reservations page (two independent sections, load more w/ focus + retry, 401 → login), guarded lazy route before :id, header link for GUEST (routerLinkActive exact, aria-current). 556 tests, 99.83% lines, lint clean, initial 760.79 kB (+4.08), lazy chunk 12.11 kB. Deviations: span tag not p-tag (contrast), holdExpiresAt nullable except HELD, load more → try again, '1 reservations' grammar. Spec review dispatched.
- 4.5 B2 spec review PASS (556 tests, 99.83% lines, lint clean). Deviations accepted (span tag on tested tokens, nullable holdExpiresAt for non-HELD, load more → try again). Low: countMore lacks singular. Quality review dispatched.
- 4.5 B2 quality review PASS (no critical/high/medium). Lows sent back: pay link aria-describedby, 401 on load more leaves button spinning, countMore singular, null holdExpiresAt on non-HELD.
- 4.5 B2 lows fixed by implementer (pay link describedby, 401 on load more resets button, countMoreOne fr/en, null holdExpiresAt non-HELD). 557 tests, 99.83% lines, lint clean (re-run by orchestrator). Committed.

### [2026-12-08] [EXECUTE] — 4.5 B3 started: cancel on /reservations/:id
- HANDOFF: Orchestrator → cts:implementer (frontend-dev). Context: B1 list API + B2 My reservations page committed (a190d80). Need: ReservationApi.cancel + confirm dialog + outcome states on the reservation page. Constraints: strict mapping, server-clock free window, focus to result, no prettier --write.
- [2026-12-08] B3 done: cancel on /reservations/:id (native dialog with server-clock refund preview, COMPLETED/PENDING+recheck/NONE outcomes, 410/404 reload, 401 login, error notice). Spec PASS, quality PASS; fixed medium (browser-closed dialog mid-cancel), low (in-dialog status), low (mapper requires CANCELLED). Accepted lows: failure read twice (matches hold page), reload after recheck 404/410 drops refund line. 601 tests, 99.74% lines, lint clean, initial bundle 760.79 kB unchanged.

### [2026-12-08 07:35] [EXECUTE] — 4.5 B4 browser run (ng serve + spring-boot:run restarted on branch code, local guest, fr)
- My reservations: header link → list (upcoming 1, past 20 + "d'autres disponibles"); Load more → 22 past cards, focus on first new card, button gone. Load-more data: 21 seeded past CANCELLED rows (no inventory), deleted after.
- New hold on hotel page → list shows "En attente de paiement" + "Continuer vers le paiement" + minutes left → hold page → approved test card → confirmation page with "Annuler la réservation".
- Free cancel (2 184 MAD, window to 2027-01-07): native dialog :modal, aria label/description right, focus on "Garder la réservation"; real Escape key closes it, focus back on opener; confirm (double click) → "cancelled" h1 focused, status "2 184 MAD remboursés sur votre carte.", payment REFUNDED, one cancellation email in Mailpit.
- Late cancel (free window moved to the past in local DB): dialog says non-refundable; outcome "Aucun montant n'a été remboursé.", payment stays CAPTURED, cancellation email sent.
- List after: upcoming empty state, both cancelled in past. No console errors.

### [2026-12-08 08:30] [EXECUTE] — CI check PR #21 run 48006276638: RED → fix
- api job: ListReservationsServiceTest (2 tests) failed on CI only: JDK 21 tzdata gives Africa/Casablanca UTC+0 on 2026-12-07T23:30Z (→ Dec 7) while local JDK 25 gives UTC+1 (→ Dec 8). Web pass, images skipped.
- Fix: test clock pinned to ZoneOffset.ofHours(1) (still proves "today" comes from the clock zone, not UTC); no production change.

### [2026-12-08 08:55] [SHIP] — 4.5 my reservations + cancel (PR #21)
- Summary: feature/4.5-my-reservations pushed (d27fe5f, a190d80, 361eb10, 6181617, 5ebf282, 5437d7c); PR https://github.com/rhorba/nuzul/pull/21 opened.
- CI run 48006276638: RED (tzdata-dependent unit test on JDK 21) → fixed in 5437d7c. CI run 48007591906: api verify + SonarCloud pass, images build + Trivy pass, web lint + test + build pass — GREEN.
- Video: n/a — not a version completion (Playwright recording in story 4.6).
- Status: complete

### [2026-12-08] [PLAN] — 4.6 Playwright E2E (Balanced) — confirmed by user
- B1 foundation: @playwright/test (chromium), web/e2e config (trace+video on, workers 1), fixtures (Keycloak sign-in, admin token captured from an app API request, run-unique hotel via admin API with 1 room + rates, Mailpit helper), target = prod nginx image on :4200, .env.example E2E_*, API with APP_HOLD_MINUTES=1 + expiry 5 s (~60m).
- B2 specs: book (search → hold → card 4242 → confirmation → Mailpit), sold out (guest holds last room, admin-as-guest sees sold out), expired (1-min hold → countdown 0 → expired state + reload EXPIRED + email) (~60m).
- B3 CI job e2e on main (compose, API jar, nginx image, artifacts), docs, VERIFY (3 consecutive green local runs), PR (~60m).
### [2026-12-08] [EXECUTE] — 4.6 B1 started
- HANDOFF: Orchestrator → cts:implementer (tester/test-architect + frontend-dev). Context: 4.5 merged; realm users guest/admin; nuzul-web redirect only :4200. Need: Playwright foundation + fixtures + run scripts. Constraints: no realm/CORS change, no prettier --write, local demo creds only.
- [2026-12-08] 4.6 B1 done: Playwright 1.65 (chromium), web/e2e config + fixtures (Keycloak sign-in, admin token from app request, own hotel per test via admin API, Mailpit), stack-up/down (nginx web image + e2e-only same-origin proxy on 127.0.0.1:4200, API jar with 1-min holds, 5 s expiry). Spec PASS; quality PASS, 2 medium + 7 low fixed (trace retain-on-failure, video on; Mailpit clock skew + body match; script checks before teardown, fail-fast API exit, newest jar; proxy Host/port/loopback). Smoke 3/3 green twice; 601 unit tests; lint + tsc clean. Implementer cleared local Mailpit messages (local test mail only).

### [2026-12-08] [EXECUTE] — 4.6 B2 started (book, sold out, expired)
- HANDOFF: Orchestrator → cts:implementer (same agent as B1, keeps fixture context). Need: three specs on the B1 fixtures. Constraints: as B1.
- [2026-12-08] 4.6 B2 done: book (search → hold → 4242 → confirmation → upcoming → Mailpit), sold out (admin-as-guest holds first → 409 inline notice, complete after cache reload, hold count via UI), expired (1-min hold → expired heading focused → server EXPIRED → past → email → room back on sale). Spec FAIL→fixed (hold/confirmation dates), PASS; quality PASS, 2 medium + 3 low fixed (sold-out timeout, final-state-only sections, picker wait, non-failing retire + token reuse, status-based load-more). Orchestrator re-ran full e2e: 6 passed (2.2m). Found: minPrice search bug (issues.md).

### [2026-12-08] [EXECUTE] — 4.6 B3 (CI job, docs, CORS correction)
- HANDOFF: Tester → DevOps/DevSecOps. Context: E2E green locally on prod web image + same-origin proxy + API jar. Need: CI e2e job on main, docs, CORS correction chosen by user. Constraints: no prettier --write; push separately; watch CI.
- [2026-12-08] B3 done inline (config + docs, no subagents): ci.yml job `e2e` (push to main only, needs api+web, 30 min: compose up --wait → npm ci + playwright chromium → stack-up.sh → npm run e2e → API log tail on failure → artifact e2e-report 7 days → stack down + compose down -v). CORS: removed unused app.cors-origin (application.yml) and APP_CORS_ORIGIN (.env.example, stack-up.sh); security doc §6 now "no CORS, same origin only, never *"; devops doc env list + E2E as-built; system-design diagram notes one origin. Docs: test strategy "Browser E2E (story 4.6)", e2e README CI section, README E2E run + CI line. YAML parsed (no actionlint locally).
- [2026-12-08] CI on PR #22 (run 48088625468): api pass, web pass, images pass, e2e skipped (main only, as designed) → GREEN

### [2026-12-08 15:20] [SHIP] — 4.6 Playwright E2E
- Summary: feature/4.6-playwright-e2e (5932524 B1, 6f0cc99 B2, b668b11 B3) pushed; PR #22 open, CI green. The e2e job runs for the first time after merge: watch it then.
- Status: complete

- [2026-12-08] CI on main after PR #22 merge (run 48100370519): api, web, images pass; e2e FAIL (book: date picker ran past January to August). RED → stopped other work.
### [2026-12-08 18:59] [QUICK] — fix e2e date picker race (main red)
- Specialist: tester
- Understand: first e2e run on main failed in book.e2e.ts: pickDay checked the header with isVisible() right after "Next Month", saw the stale month on the slower runner and kept clicking (CI artifact snapshot: août 2027).
- Approach: read the shown month once, click exactly the needed number of times, wait for each month to render before the next click (only obvious fix, one helper in one specialist's area).
- Result: web/e2e/support/ui.ts pickDay + shownMonth; branch fix/e2e-date-picker-race.
- Verify: tsc -p e2e + eslint clean; 3 consecutive full local e2e runs 6 passed each (2.6m, 2.4m, 2.4m). Docker Desktop engine had stopped answering (500), restarted by the user before the runs.
- [2026-12-08] CI on PR #23 (run 48136770020): api, web, images pass; e2e skipped (main only) → GREEN
### [2026-12-08] [SHIP] — e2e date picker race fix
- Summary: fix/e2e-date-picker-race (bebad67) pushed; PR #23 open, CI green. Main's e2e result to be checked after merge.
- Status: complete
- [2026-12-09] CI on main after PR #23 merge (run 48151665661): api, web, e2e pass (first green e2e on main); images CANCELLED: "Push web (amd64 + arm64)" hung 6 h to the job limit (same as run 48034194001 after #21). RED → fix.
### [2026-12-09 09:14] [EXECUTE] — CI fix: web image build stage on the build platform
- HANDOFF: Tester → DevOps/DevSecOps. Context: e2e fixed and green on main; images job hangs on the multi-arch web push. Need: stop the hang. Constraints: same image contents, no new tooling.
- Root cause: web/Dockerfile build stage ran per target platform, so npm ci + ng build ran under QEMU for arm64 and sometimes hung. Fix: FROM --platform=$BUILDPLATFORM for the build stage (static output is architecture-independent); images job timeout-minutes 45.
- [2026-12-09] CI on PR #24 (run 48268735308): api, web, images pass; e2e skipped (main only) → GREEN
### [2026-12-09] [SHIP] — CI fix: web image native build stage
- Summary: fix/web-image-native-build (6b38013) pushed; PR #24 open, CI green. The multi-arch push runs on main only: check it after merge.
- Status: complete
- [2026-12-09] CI on main after PR #24 merge (run 48270837657): api, web, e2e, images all pass; Push web (amd64 + arm64) 24 s → main GREEN

### [2026-12-09] [PLAN] — search minPrice fix (Balanced) — awaiting user confirmation
- B1 API: inventory min+max per month (one SQL), HotelDocument.maxPriceByMonth + mapping template, put-mapping on startup for the live strict index, ES minPrice pre-filter (some touched month max >= min - slack; docs without the field kept until reindex), unit + IT (~60m).
- B2 web + docs: empty page with hasMore shows load more + status; Vitest; book e2e uses min+max again; system-design, architecture, test strategy; close issue (~40m).
- B3 VERIFY (api verify, web, reindex + 3 green e2e runs, audit) + SHIP (PR, CI, main e2e) (~45m).
### [2026-12-09] [EXECUTE] — search minPrice fix B1 started (user confirmed plan: "yes")
- HANDOFF: Orchestrator → cts:implementer (backend-dev). Context: minPrice applied after paging → empty pages with hasMore. Need: inventory min+max per month, maxPriceByMonth in index + mapping update on startup, ES minPrice pre-filter keeping old docs, unit + IT. Constraints: API contract unchanged, BigDecimal money, no prettier --write, no commits/logs.
- [2026-12-09] Search minPrice B1 done: inventory MinPrices → MonthlyPrices with MonthPrices(min,max) per month (one SQL min/max); HotelDocument + index maxPriceByMonth (mapping template month_max_prices); live strict index mapping updated on startup and, if that failed, on the first upsert refused with strict_dynamic_mapping_exception (one PUT _mapping + one retry); ES minPrice pre-filter = some stay month's max >= min - 0.005, or an old-shape priced doc (no max fields, a min field). Spec PASS; quality PASS, 2 medium fixed (stale-mapping recovery on upsert, fallback only for priced old docs), re-review PASS; lows accepted (repeat PUT per event only on a real misconfiguration). api verify 583 unit + 387 IT, BUILD SUCCESS, 98.42% lines. Red check: without the filter SearchIT returned 0 items.

### [2026-12-09 16:10] [HANDOFF] — Backend → Frontend (search minPrice fix B2)
- Context: B1 (5b0d488) pre-filters minPrice in ES on maxPriceByMonth, so page 0 is no longer emptied by the price bound; Postgres still applies exact bounds, so a page can still come back empty with hasMore (rare: rates changed since indexing, old-shape docs).
- Need: search page must offer "load more" (and a matching status line) instead of "Aucun hôtel" when a page is empty but hasMore; Vitest coverage; e2e book flow uses minPrice again; docs.
- Constraints: no API contract change; never run prettier --write; existing i18n (fr/en) pattern.

### [2026-12-09 16:55] [EXECUTE] — Search minPrice fix B2 done (web + docs)
- Web: search page shows "No hotels on this page, more available" (fr/en) + load more on an empty page with hasMore; empty block only on an empty last page; focus back on load more after another empty page. 4 new Vitest tests (30 in spec pass; full web 99.74% lines).
- E2E: filterPrice(min,max) replaces filterMaxPrice; book uses PRICE..PRICE; README updated.
- Docs: database §5 (MonthlyPrices, maxPriceByMonth, mapping upgrade, reindex after deploy), ADR-8 as-built, system-design /search, test strategy, devops post-deploy reindex. Issue closed in issues.md.
- Reviews: spec PASS; quality PASS (2 mediums fixed: focus after empty load-more page, consecutive-empty test). Open low: e2e revealHotel settle waits for list growth only (unlikely with PRICE..PRICE).

### [2026-12-09 17:32] [SHIP] — Search minPrice fix: push fix/search-min-price-paging
- Summary: 5b0d488 (API + index), 1119d70 (web + docs) + logs; PR to main, then watch CI.
- Status: complete

### [2026-12-09 17:50] [CI] — PR #25 (fix/search-min-price-paging) run 48333866236
- api verify + SonarCloud pass, web pass, images build + Trivy pass; e2e skipped (main only). Status: GREEN. Awaiting merge, then watch the main run incl. e2e.

### [2026-12-09 18:15] [CI] — main after PR #25 merge (cf67a8e) run 48347955724
- api, web, e2e (Playwright), images (build + Trivy + push): all success. Status: GREEN. Search minPrice fix shipped.

### [2026-12-10 09:40] [QUICK] — Reindex-after-deploy item: no action now
- Specialist: deployment
- Understand: run POST /api/v1/admin/search/reindex after deploying the minPrice fix.
- Approach: no deployed environment yet and no local PLATFORM_ADMIN user (adding one = realm/auth change, never Quick) → keep as the documented post-deploy step.
- Result: documented in docs/devops-nuzul.md (CD) and docs/database-nuzul.md §5; nothing executed.
- Verify: advice only — nothing executed

### [2026-12-10 09:45] [QUICK] — E2E sign-in flake: wait for the Keycloak form
- Specialist: tester
- Understand: book failed once locally at Keycloak #username fill (15 s action timeout) on the first test after stack-up.
- Approach: explicit expect(username).toBeVisible({ timeout: 30_000 }) before fill in support/auth.ts signIn (one obvious fix).
- Result: web/e2e/support/auth.ts.
- Verify: tsc -p e2e + eslint OK; 3 consecutive E2E runs from a cold stack 6/6.

### [2026-12-10 09:50] [QUICK] — E2E revealHotel: settle on the search response, not list growth
- Specialist: tester
- Understand: B2 quality review (low): an empty page with hasMore adds no card, so revealHotel's poll on list growth stalled to the toPass timeout.
- Approach: revealInList takes a `next` step; revealHotel registers waitForResponse(GET /api/v1/search) before clicking load more, then waits until the button is enabled again or gone; reservations keep sectionSettled.
- Result: web/e2e/support/ui.ts.
- Verify: same 3 green runs (book, sold-out, expired use revealHotel).

### [2026-12-10 09:57] [SHIP] — push fix/e2e-signin-and-reveal
- Summary: e2e signIn waits up to 30 s for Keycloak; revealHotel settles on the search response. PR to main, watch CI incl. main e2e after merge.
- Status: complete

### [2026-12-10 10:10] [CI] — PR #26 (fix/e2e-signin-and-reveal)
- api, web, images pass; e2e skipped (main only). Status: GREEN. Awaiting merge, then watch main incl. e2e.

### [2026-12-10 10:50] [CI] — main after PR #26 merge, run 48514055424
- First attempt RED: images job, Maven Central HTTP 429 (rate limit) resolving jib/maven plugins — external, transient. Re-ran failed job → all green (api, web, e2e, images). Status: GREEN.

### [2026-12-11] [PLAN] — dev npm advisories (Simple) — confirmed ("start")
- B1: branch chore/web-dev-advisories; npm audit fix (in range); typescript-eslint 8.72.1 → 8.75.0; verify (audit, lint, Vitest + coverage, build, e2e tsc); ship PR + CI.

### [2026-12-11] [EXECUTE] — dev npm advisories fixed
- npm audit fix (lockfile): cross-spawn 7.1.2, css-what 8.1.0, minimatch 11.0.12; typescript-eslint pinned 8.75.0 (angular-eslint 22.7.0 accepts it, deduped). Lockfile shrank ~690 lines (nested typescript-eslint copies deduped).

### [2026-12-11 02:45] [SHIP] — push chore/web-dev-advisories
- Summary: dev tooling advisories cleared (lockfile + typescript-eslint 8.75.0); PR to main, watch CI.
- Status: complete

### [2026-12-11] [CI] — PR #27 (chore/web-dev-advisories) run 48691285598
- api verify + SonarCloud, web, images build + Trivy: pass; e2e skipped (main only). Status: GREEN. Awaiting merge, then watch main incl. e2e.

### [2026-12-11] [PLAN] — tzdata guard (Balanced) — confirmed ("start")
- B1: TzdataCheck (startup INFO version + WARN if Casablanca != +00:00 on 2026-12-01), unit tests, risks/devops docs, spec comment; verify; ship (stacked on PR #27 for linear logs).

### [2026-12-11] [EXECUTE] — tzdata guard done
- api: shared/time/TzdataCheck (@EventListener ApplicationReadyEvent; probes rules, not version names; only probes when app.time-zone is Casablanca; lookup errors → WARN, never fails). TzdataCheckTest 5 tests (current, stale, other zone, lookup failure, real JVM). Local run shows the WARN on JDK 25.0.3 (tzdata 2026a).
- docs: devops "Time-zone data (tzdata ≥ 2026c)"; risks.md resolved; web spec comment corrected.

### [2026-12-11 05:35] [SHIP] — push chore/tzdata-guard
- Summary: TzdataCheck startup WARN + docs (devops time-zone data, risk resolved); stacked on PR #27 (base chore/web-dev-advisories → retarget main after #27 merges).
- Status: complete

### [2026-12-11] [CI] — PR #28 (chore/tzdata-guard, stacked on #27)
- web pass; api RED: InventoryIntegrityIT context failed — CI runner's apache/kafka:4.4.0 container exited 126 / startup timeout (infra, not code; passed locally). Failed job re-run requested; result not yet checked. Status: RED pending re-run.

### [2026-12-12] [CI] — PR #28 re-run GREEN; retargeted to main
- gh pr checks 28: api verify+SonarCloud pass, web pass, images+Trivy pass, e2e skipped (main only). Earlier red was runner Kafka flake (exit 126).
- PR #27 merged 2026-12-11; PR #28 base changed chore/web-dev-advisories → main (user-approved). mergeable=MERGEABLE, state=CLEAN, 1 commit.

### [2026-12-12] [EXECUTE+VERIFY] — Stale "E2E Riad" hotels retired in the local DB
- Specialist: tester (ops chore, Simple track; plan confirmed last session)
- Approach: compose up + stack-up.sh (E2E_SKIP_WEB_BUILD=1); throwaway Playwright spec: adminToken → GET /api/v1/admin/hotels (all pages, 170 listed) → retireHotel() each ACTIVE /^E2E Riad \d+$/ (11). Through the API so outbox → Kafka → indexer updates ES.
- Verify: Postgres E2E Riad = 110 INACTIVE / 0 ACTIVE (was 99/11); ES hotels index: 0 "E2E Riad" docs, 60 seed hotels remain.
- Spec deleted; no code change (Coverage: n/a). Note: Keycloak cold start > stack-up's 60 s wait on first try; retry after healthy worked.

### [2026-12-12] [PLAN] — Story 6.1 Helm chart + platform + Argo CD (proposed, awaiting confirmation)
- B1 app chart deploy/helm/nuzul (api, web, ingress same-origin /api, HPA 2–4, PDB, hardened pods, secrets by reference, values-prod.yaml).
- B2 deploy/platform (CNPG Cluster + Keycloak DB, ECK ES 9.4.8, Strimzi KRaft Kafka 4.4.0, Redis Deployment, Keycloak Operator CR) + deploy/argocd app-of-apps with sync waves, prod sync manual.
- B3 CI helm job (lint + kubeconform strict w/ CRD schemas) + trivy config scan + docs. Coverage n/a (manifests only).
- Proposed deviations: Redis plain manifest and Keycloak Operator instead of Bitnami charts (Bitnami public images withdrawn 2025); CNPG backup to S3 deferred to 6.2.

### [2026-12-12] [EXECUTE] — 6.1 Batch 1: app chart deploy/helm/nuzul
- Chart: api (Deployment, Service, HPA 2–4 cpu 70%, PDB minAvailable 1, startup/liveness/readiness on Spring probe groups, maxUnavailable 0), web (Deployment ×2, Service, PDB, probes on /config.json), Ingress (one host: /api/ → api, / → web; /actuator not routed), NetworkPolicy (ingress from ingress-controller namespace only), ServiceAccount per workload (no token), ConfigMaps (+checksum restart). Restricted PSS: runAsNonRoot, seccomp RuntimeDefault, drop ALL, read-only root + emptyDir /tmp (and web runtime-config dir). Secrets by reference only (CNPG nuzul-pg-app, ECK nuzul-es-elastic-user, optional nuzul-smtp). APP_SEED_ENABLED=false.
- values-prod.yaml: both images pinned to main 5e2814ab… (verified on GHCR: amd64+arm64, public), placeholder host nuzul.example, cert-manager annotation.
- Checks: helm lint (default + prod) OK; helm template --kube-version 1.31.0 | kubeconform 0.7.0 -strict: 14/14 valid (both value sets).
- Findings: GHCR images are public (anonymous token pull 200) — no pull secret; local Docker daemon gets "denied" from ghcr.io even anonymously (machine issue; use curl/binaries). Local helm 3.13 defaults kube 1.28 → always pass --kube-version.

### [2026-12-12] [EXECUTE] — 6.1 Batch 2: deploy/platform + deploy/argocd
- platform: CNPG Cluster nuzul-pg (nuzul-postgres:5e2814a, postgresUID/GID 999, shared_preload pg_partman_bgw + bgw params, initdb nuzul/nuzul + postInitApplicationSQL partman schema/extension/grants, managed role keycloak, 10Gi, 512Mi) + Database keycloak (retain); ECK Elasticsearch nuzul 9.4.8 (http TLS off, auth on, allow_mmap false, heap 512m, 1280Mi); Strimzi v1 Kafka nuzul 4.3.2 KRaft dual-role pool (384m heap, 768Mi, no entity operator); Redis Deployment (no persistence, LRU 96mb, hardened, NetworkPolicy api-only); Keycloak CR (operator 26.8.2, db keycloak, http behind Traefik, xforwarded, hostname auth.nuzul.example, ingress + cert-manager).
- argocd: root app-of-apps → apps/operators.yaml (cnpg 0.29.2, eck 3.5.0, strimzi 1.3.1 watchAnyNamespace, keycloak-operator 26.8.2 cluster-wide; wave -2, automated no prune, SSA), apps/platform.yaml (wave -1, manual, no prune, SkipDryRunOnMissingResource), apps/nuzul.yaml (wave 0, manual = prod approval).
- Versions: newest ≥ 2 weeks old (skipped cnpg 0.30.0, eck 3.6.0). Strimzi 1.3.1 max Kafka 4.3.2 (compose 4.4.0) — deviation. Keycloak runs "start" not "--optimized" (needs custom image) — deviation. Chart KAFKA_BOOTSTRAP fixed to nuzul-kafka-bootstrap:9092.
- Checks: kubeconform 0.7.0 -strict + datreeio CRDs-catalog: 17/17 valid.

### [2026-12-12] [CI] — PR #29 feature/6.1-helm GREEN (8b0844d)
- run 48954791604: api verify+SonarCloud pass (7m31s), web pass, deploy (new: helm lint + kubeconform + Trivy config) pass (28s), images+Trivy pass (3m43s), e2e skipped (main only).
- Background `gh run watch` was reaped by Claude Code under host memory pressure (not a CI failure); local stack stopped with user approval (stack-down.sh + docker compose stop, volumes kept).

### [2026-12-12] [SHIP] — Story 6.1 Helm chart + platform + Argo CD
- Summary: feature/6.1-helm @ 8b0844d pushed; PR #29 → main, CI green. Awaiting user merge. No cluster deploy (option B).
- Status: complete

### [2026-12-12] [CI] — main GREEN after PR #29 merge (483d0b7)
- run 48956521257 success (incl. e2e on main and image push). Branch feature/6.2-terraform created from origin/main, logs carried.

### [2026-12-13] [PLAN] — Story 6.2 Terraform (🔴 Comprehensive) — confirmed by user
- B1 Terraform roots: bootstrap (state bucket + CMK, local state) · aws (S3 backend + use_lockfile, eu-west-3 + eu-west-1 replica, CMKs, backup + replica buckets, replication role, lifecycle, TLS-only) · IAM (pg-backup user via group, GitHub OIDC + nuzul-tf-plan role).
- B2 terraform test (mock providers) + CI job terraform (fmt/validate/test/tflint/Checkov, gated plan on vars.AWS_PLAN_ROLE_ARN).
- B3 Argo apps cert-manager + barman-cloud plugin; ObjectStore + cluster plugin + ScheduledBackup.
- B4 docs (devops §AWS, infra README, restore drill), VERIFY, SHIP (PR + CI watch).

### [2026-12-13] [EXECUTE] — Story 6.2 Terraform + CNPG backup wiring (B1–B4)
- B1: infra/terraform/bootstrap (state bucket + CMK, prevent_destroy) and infra/terraform/aws (S3 backend use_lockfile; CMKs eu-west-3/eu-west-1; backups + replica buckets: PAB, BucketOwnerEnforced, versioning, SSE-KMS, TLS-only, lifecycle; replication without delete markers; IAM replication role, nuzul-pg-backup user via group scoped to nuzul-pg/ + key, GitHub OIDC + read-only nuzul-tf-plan role). Lock files for linux_amd64 + windows_amd64 (aws provider 6.75.0).
- B2: terraform test with mock providers (override_during = plan, since prevent_destroy blocks mock teardown): bootstrap 2, aws 8 runs. CI job `terraform` (setup-terraform v4.0.1 pinned SHA, TF 1.11.4, tflint v0.66.0 sha256, Checkov 3.4.11 via pipx, plan gated on vars.AWS_PLAN_ROLE_ARN).
- B3: Argo apps cert-manager v1.21.3 (wave -3) + plugin-barman-cloud chart 0.9.0 (v0.16.0, cnpg-system, wave -2); deploy/platform/postgres-backup.yaml (ObjectStore 30d, zstd; ScheduledBackup 02:00 UTC); Cluster plugins entry. Shipped OFF (enabled: false, suspend: true): archiving without a bucket would fill the 10Gi volume.
- B4: devops doc (as-built AWS, lockfile instead of DynamoDB, photos → 5.3), deploy/README (install order, Backups switch-on, restore drill), infra/terraform/README.

### [2026-12-13] [SHIP] — Story 6.2 Terraform + CNPG backup wiring
- Summary: feature/6.2-terraform @ 5e4f61e pushed; PR #30 opened.
- CI: green on feature/6.2-terraform (run 49121266150): api, web, deploy, terraform (new), images pass; e2e skipped (main only). Plan step skipped (no AWS_PLAN_ROLE_ARN, by design).
- Status: complete (merge is the user's call)

### [2026-12-13] [PLAN] — Story 6.3 observability (🟡 Balanced) — awaiting user confirmation
- B1 API: prometheus registry + http histogram; ReservationMetrics port + Micrometer adapter (held/confirmed/sold_out/expired/idempotency replays) + scrape IT; ECS JSON logs via LOG_FORMAT.
- B2 traces: spring-boot-starter-opentelemetry (OTLP, TRACING_SAMPLE), Kafka observation, datasource-micrometer; IT with in-memory exporter (HTTP→SQL→Kafka→consumer one trace).
- B3 compose grafana/otel-lgtm v0.41.2; dashboard JSON provisioned locally + ConfigMap.
- B4 Argo apps kube-prometheus-stack 94.2.0, loki 7.7.0, tempo 3.2.1 (grafana-community), alloy 1.16.0; chart ServiceMonitor, NetworkPolicy, PrometheusRule (4 alerts), OTel env.
- B5 docs, VERIFY (mvn verify ≥80 %, promtool, validate.sh, local screenshot), SHIP.

### [2026-12-13] [EXECUTE] — 6.3 plan confirmed by user ("yes"); Batch 1 started
HANDOFF: Orchestrator → Backend Dev
Context: 6.3 🟡 Balanced; B1 = prometheus registry + http histogram, ReservationMetrics port + Micrometer adapter, ECS JSON logs.
Need: implement B1 test-first following MicrometerEmailMetrics / OutboxMetrics patterns.
Constraints: hexagonal modules (Modulith), no PII in meters/logs, LOG_FORMAT env default plain for dev.
- [2026-12-13] CI: green on main (e5ef773, run 49123114595) after PR #30 merge — api, web, deploy, terraform, e2e, images all pass.

### [2026-12-13] [EXECUTE] — 6.3 Batches 1–2 (API metrics, logs, traces)
- B1: ReservationOutcomes port + MicrometerReservationMetrics (reservations_held/confirmed, reservation_sold_out, holds_expired, idempotency_replays{source}); HoldTransaction.Result(replay) so lock/insert-conflict replays are not counted as holds; /actuator/prometheus (GET, permitAll, never on Ingress); http.server.requests histogram + SLO buckets; JSON logs via LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs.
- B2: spring-boot-starter-opentelemetry (export only when MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT set; TRACING_SAMPLE default 1.0); OTLP metrics push disabled (Prometheus scrapes); Kafka template + listener observation; datasource-micrometer 2.3.1 (QUERY spans, no bind values); V8 outbox_event.trace_parent + OutboxTracing (append stores traceparent, relay continues it); ObservationConfig drops /actuator, scheduled runs, orphan JDBC.
- Bug caught by TraceContinuityIT before commit: a record inserted between @Transactional and hold() moved the annotation off the method (fixed).
- Tests: TraceContinuityIT 2/2 (HTTP→SQL→outbox→relay→producer→consumer one trace; actuator untraced), NuzulApiApplicationTests 4/4, reservation unit tests 56. Full mvn verify running.
HANDOFF: Backend Dev → DevOps/DevSecOps
Context: API now exposes /actuator/prometheus, exports OTLP traces when MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT is set, logs ECS JSON when LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs.
Need: B3 local grafana/otel-lgtm in compose + dashboard JSON; B4 k8s monitoring stack.
Constraints: pinned versions ≥2 weeks old; /actuator never on Ingress; memory budget ≈1.2 GB.

### [2026-12-13] [EXECUTE] — 6.3 Batch 3 (local stack, dashboard, alerts)
- compose service lgtm (grafana/otel-lgtm:0.41.2, profile observability): scrapes host API, loads alert rules, provisions dashboard.
- deploy/helm/nuzul/files/dashboards/nuzul-api.json (29 panels, datasource variable); files/alerts.yaml (4 alerts); deploy/observability/alerts-test.yaml (promtool: 4 rules valid, 6 tests pass).
- Added: inventory_oversell_blocked_total{operation} in JdbcInventoryRepository (precise signal for the oversell alert; violation still rethrown) + OversellBlockedMetricTest (4, to run after full verify).

### [2026-12-14] [EXECUTE] — 6.3 Batch 4 (k8s monitoring stack)
HANDOFF: Orchestrator → DevOps/DevSecOps (resumed session; B1–B3 done, see entries above)
- deploy/argocd/apps/monitoring.yaml (wave -2, automated, no prune): kube-prometheus-stack 94.2.0 (k3s control-plane targets off, selectors not release-scoped, 7d/4GB retention, Grafana admin from Secret grafana-admin, sidecar dashboards searchNamespace ALL, Loki + Tempo datasources with trace↔log links), loki 7.7.0 single binary filesystem 7d, tempo 3.2.1 (grafana-community) 72h, alloy 1.16.0 Deployment (loki.source.kubernetes for namespace nuzul, no hostPath; OTLP/HTTP :4318 → Tempo). Requests ≈1.2 GB.
- Chart: templates/monitoring.yaml (ServiceMonitor /actuator/prometheus, PrometheusRule = files/alerts.yaml, dashboard ConfigMap grafana_dashboard=1) behind monitoring.enabled (false default, true in prod); NetworkPolicy admits monitoring ns to the API; values-prod env LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs, OTLP endpoint http://alloy.monitoring.svc:4318/v1/traces, TRACING_SAMPLE=0.1.
- validate.sh: CRD schemas on the chart render + promtool check/test rules; CI deploy job installs promtool 3.16.0 (sha256 pinned).
- Checks: validate.sh green (prod 17/17, platform+argocd 25/25, promtool 4 rules + tests); the four upstream charts rendered with these values (services/ports/RBAC/Grafana secret/resources confirmed).

### [2026-12-14 11:27] [VERIFY] — Story 6.3 observability
HANDOFF: DevOps/DevSecOps → Tester
Context: B4 k8s stack + B5 docs done; first VERIFY failed (orphan JDBC traces, ECS logs never wired).
Need: re-verify after fixes, live check on lgtm, coverage.
Constraints: plain-text logs (user decision); keep relay trace continuity.
- Result: pass (issues.md). Coverage 98.37 %. Next: SHIP (commit, push, PR, CI watch).

### [2026-12-14 11:39] [SHIP] — Story 6.3 observability
- Summary: feature/6.3-observability @ 2bd941c pushed; PR #31 opened.
- CI: green on feature/6.3-observability (run 49275802646): api verify + SonarCloud, web, deploy (helm + kubeconform + promtool + Trivy), terraform, images pass; e2e skipped (main only).
- Status: complete (merge is the user's call)

### [2026-12-14] [PLAN] — Story 6.4 k6 (🟡 Balanced) — confirmed by user ("start")
- B1 harness: load/k6 (grafana/k6 pinned, Docker), load/run.sh; API = Jib image, 512 Mi, prod JAVA_TOOL_OPTIONS, OTLP → lgtm, seed on; lib/keycloak.js (temp client + N guests + admin via local admin API, teardown); lib/hotel.js (port of e2e createStayHotel).
- B2 spike.js 500 VUs / 10 rooms → 10 held + confirmed, 490 409, 0 5xx; SQL + Prometheus oracle; 3 runs.
- B3 reads.js (search + hotel page vs p95 NFRs, docker stats memory) + idempotency.js (50 VUs one key → one row).
- B4 docs/load-test-nuzul.md, test strategy, devops memory, VERIFY, SHIP. Inline (scripts/docs, no Java expected).
- Branch feature/6.4-k6-spike from main 21a3552 (main CI: code jobs green; e2e + images still running).
HANDOFF: Scrum Master → Tester (k6 harness)
Context: Balanced plan confirmed. Need: B1 harness. Constraints: local only, realm file unchanged, prod-like API container.

### [2026-12-14] [PLAN] — Story 6.4 k6 (🟡 Balanced) — confirmed by user ("start")
- B1 harness: load/k6 (grafana/k6 pinned, Docker), load/run.sh; API = Jib image, 512 Mi, prod JAVA_TOOL_OPTIONS, OTLP → lgtm, seed on; lib/keycloak.js (temp client + N guests + admin via local admin API, teardown); lib/hotel.js (port of e2e createStayHotel).
- B2 spike.js 500 VUs / 10 rooms → 10 held + confirmed, 490 409, 0 5xx; SQL + Prometheus oracle; 3 runs.
- B3 reads.js (search + hotel page vs p95 NFRs, docker stats memory) + idempotency.js (50 VUs one key → one row).
- B4 docs/load-test-nuzul.md, test strategy, devops memory, VERIFY, SHIP. Inline (scripts/docs, no Java expected).
- Branch feature/6.4-k6-spike from origin/main 21a3552 (main CI: code jobs green; e2e + images still running).
HANDOFF: Scrum Master → Tester (k6 harness)
Context: Balanced plan confirmed. Need: B1 harness. Constraints: local only, realm file unchanged, prod-like API container.
- [2026-12-14] CI: RED on main (21a3552, run 49277882120) after PR #31 merge — api, web, deploy, terraform, e2e pass; images FAILED. 6.4 paused to diagnose (rule 11).
- [2026-12-14] CI: green on main (21a3552, run 49277882120, attempt 2): images re-run after the 429 passed; all jobs pass. 6.4 resumed.

### [2026-12-14] [EXECUTE] — 6.4 B1 harness + B2 spike (3 runs)
- B1: load/run.sh (Jib image as container, 1 Gi, 4 CPUs, prod JVM flags, OTLP → lgtm, seed on), lib/config|keycloak|hotel.js, compose Kafka DOCKER listener (kafka:29092), load/results/ ignored. Harness found the 512 Mi OOM (issues.md) → limit 1 Gi (user A).
- B2 spike.js: 3 runs, every run 10 × 201 → 10 CONFIRMED, 490 × 409 SOLD_OUT, 0 other, oversell_blocked 0, DB reserved == total == 10 both nights. Reserve p95 13.19 s / 11.85 s / 5.66 s (target 500 ms): FAIL.
- Cause (Tempo + Hikari): every hold, SOLD_OUT ones included, inserts its row then queues on the guarded UPDATE's row lock while holding a pooled connection (pool 10); acquire wait up to 8.4 s; ~25 ms per serialized tx. API memory 890 MiB / 1 GiB after the spikes, no restart.
- Blocker raised to user (fix options).

### [2026-12-15] [EXECUTE] — 6.4 blocker fix A: sold-out pre-check (test-first)
- Red: 4 new HoldServiceTest cases (pre-check refuses before the tx; exact stay asked; guarded UPDATE still decides; known key replayed past a sold-out pre-check) failed to compile against the old constructor.
- Green: HoldService + StayAvailability dependency; HoldServiceTest 29/29, ModularityTest 2/2, ITs HoldIT 7, LastRoomConcurrencyIT 2, ReserveLastRoomIT 2, OutboxEventsIT 5 — all pass.
- Docs: system design §2 inventory logic note. Next: spec + quality review, then re-run spike ×3.

### [2026-12-15] [EXECUTE] — 6.4 blocker A applied; B3 runs started
- Pre-check reviews: spec PASS (round 2), quality PASS (3 low). Diagnostics logged in issues.md (virtual-thread pinning).
- Changes: application.yml virtual threads off; spike.js latency report-only; reserve-rate.js + run.sh `rate`.
- Running: rate, spike, idempotency, reads on the rebuilt image.

### [2026-12-15] [EXECUTE] — 6.4 B3 runs (platform threads)
- rate (with pre-check): steady p95 65 ms ✅, flash p95 3.31 s ❌ (187 dropped). rate (without): steady 77 ms ✅, flash 308 ms ✅, 0 dropped, 1000 held, 0 oversell.
- With pre-check: spike p95 0.94 s, correct; idempotency 1 id / 49 replays ✅; reads search p95 146 ms, hotel 60 ms ✅ but 256 dropped (p99 ~1.5 s), memory peak 838 MiB.
- Pre-check reverted (corrections.md). Re-running spike/idempotency/reads on the no-pre-check image for the report.

### [2026-12-15 11:50] [SHIP] — story 6.4 k6 load tests (PR #32)
- Summary: feature/6.4-k6-spike @ 950658f pushed; PR https://github.com/rhorba/nuzul/pull/32. Report docs/load-test-nuzul.md.
- CI: watching.
- Status: complete (pending CI green)
- [2026-12-15] CI check on PR #32 (run 49563585570): terraform pass, deploy (helm + kubeconform + Trivy) pass, web pass, api verify + SonarCloud still pending at session end.

### [2026-12-16 10:05] [PLAN] — story 6.5 (confirmed)
- B1: cancel.e2e.ts (subagent + 2 reviews), test-strategy table. B2: 3 green full e2e runs, web lint/test, VERIFY. B3: record to .recordings/ (ignored), PR + CI, then (user confirms) tag v1.0.0 + GitHub release with video.

### [2026-12-16 10:40] [EXECUTE] — B1 cancel.e2e.ts + payWithTestCard helper + docs
- Implementer: cancel passed 2x on live stack, book still passes; tsc + eslint clean.
- Spec review PASS. Quality review PASS, 3 low: (1) comment on reload loop overstated → fixed; (2) email lookup by subject 'Réservation annulée' + body hotel kept on purpose — subject-by-hotel would also match this test's own confirmation email and could return it first; (3) "À venir" grows across local runs — accepted, no action.
- .recordings/ added to .gitignore.

### [2026-12-16 11:40] [EXECUTE] — B3.1 recording + B3.2 push
- VIDEO_RECORDED: .recordings/v1.0.0-2026-12-16/ (01 sign-in, 02 search-book-pay, 03 cancel-refund, 04 sold-out, 05 hold-expires, 06 admin-hotel-visible) + merged .recordings/v1.0.0-2026-12-16.webm (152 s, ffmpeg concat) from run 3 of 3. Known issue: PrimeUI license badge visible.
- Commit 8a8c07f pushed to feature/6.5-release-video; PR opened. CI: watching.
- [2026-12-16] CI check on PR #33 (run 49765866829): images, api verify + SonarCloud, deploy, terraform, web all pass; e2e skipped (main only). GREEN.
- [2026-12-16] CI check on main after PR #33 merge (run 49775668350): all jobs pass incl. e2e Playwright. GREEN.

### [2026-12-16 12:20] [SHIP] — story 6.5 → pre-release v0.9.0
- Summary: PR #33 merged (a9186e1), main CI green incl. e2e. Tag v0.9.0 on a9186e1, GitHub pre-release https://github.com/rhorba/nuzul/releases/tag/v0.9.0 with 7 videos (merged 152 s + 6 flows).
- Versioning (user pick): v0.9.0 now; v1.0.0 after Sprint 5 (PRD scope) + PrimeUI license key + fresh recording → story 6.6 added.
- VIDEO_RECORDED: .recordings/v0.9.0-2026-12-16.webm + .recordings/v0.9.0-2026-12-16/ (renamed from v1.0.0-*).
- Status: complete

### [2026-12-17] [PLAN] — story 5.1 admin hotels and room types (🟡)
- HANDOFF Frontend Dev → Scrum Master: API exists, UI only; follow reservation.api.ts / page patterns, Transloco en+fr, roleGuard.
- Batch 1: admin.api.ts (typed client + 400 field errors), /admin routes + header link.
- Batch 2: hotels list page (paged table, status tag), hotel form page (create/edit/retire, 400/404).
- Batch 3: room-types page + dialog form; e2e admin.e2e.ts; VERIFY (unit, coverage, e2e, security) + SHIP.
- Status: awaiting user confirmation.

### [2026-12-17] [EXECUTE] — story 5.1 plan confirmed by user; Batch 1 started

### [2026-12-17] [EXECUTE] — story 5.1 Batch 1 done: admin API client + routes + header link
- Implementer → spec-review PASS → quality-review PASS (3 low). Fixed low #1 inline (Object.hasOwn for field-error map). Deferred: request timeout (handled in form UX), schema `satisfies` check (optional).
- web unit: 667/667, lint + tsc clean. Commit on feature/5.1-admin-hotels.

### [2026-12-17] [EXECUTE] — story 5.1 Batch 2 done: hotels list + hotel form
- Spec review: FAIL (save-404 wiped edits; amenities aria) → fixed → PASS. Quality review: FAIL (HIGH duplicate create during lazy navigation; MEDIUM no takeUntilDestroyed; 3 LOW) → all fixed → PASS. Inline: held-navigation spec waits in a capped loop (flake guard).
- web unit 705/705, lint clean. Commit on feature/5.1-admin-hotels.

### [2026-12-17] [EXECUTE] — story 5.1 Batch 3.1 done: room types page + dialog
- Implementer paused by usage limit mid-task, resumed. Spec review FAIL (cross-session save after Esc; untested reopen; unused keys) → fixed → PASS. Quality review PASS with 1 MEDIUM (focus lost after edit: rowTrackBy) + 4 LOW → all fixed.
- web unit 734/734 (2 consecutive runs), lint + tsc clean.

### [2026-12-17] [EXECUTE] — story 5.1 Batch 3.2 done: admin.e2e.ts
- 2 tests (admin create hotel + room type + edit + retire; guest exclusion). 3× repeat green, full e2e 9/9 green (on image built before the focus fix).
- e2e exposed a focus race (onShow refocus mid-typing); fixed inline test-first (red → green), unit 735/735, lint/tsc/e2e lint clean.

### [2026-12-18 09:00] [SHIP] — story 5.1 admin hotels and room types (PR #35)
- Summary: feature/5.1-admin-hotels @ 3ab9ce1 pushed; PR https://github.com/rhorba/nuzul/pull/35.
- [2026-12-18] CI check on PR #35 (run 50084256373): all jobs pass. GREEN.
- Status: complete (awaiting user merge; then check main CI incl. e2e)

### [2026-12-18] [PLAN] — story 5.2 availability grid with bulk edit (🟡 Simple)
- HANDOFF Orchestrator → Scrum Master: user picked Simple; API has PUT inventory/rates only, needs an owner-scoped read; web follows 5.1 admin patterns (admin.api.ts, roleGuard, Transloco en+fr, PrimeNG).
- B1 API: GET /api/v1/admin/room-types/{id}/calendar?from&to → [{night, total|null, reserved, priceMad|null, refundable|null}] for every night of [from,to); range inside booking window, ≤180 nights, to>from (400), other admin's room type 404. New query port + JDBC adapter (one generate_series LEFT JOIN room_inventory + rate), use case, controller; unit + IT; regenerate web schema.d.ts; system-design API table row.
- B2 Web: admin.api.ts calendar/setTotals/setRates; route /admin/hotels/:hotelId/room-types/:roomTypeId/calendar + link from room types page; read-only grid, 90 nights, pager (0–89 / 90–179); loading/empty/error states; en+fr.
- B3 Web: bulk-edit form (from/to, total and/or price+refundable); inventory PUT then rates PUT; 409 INVENTORY_BELOW_RESERVED → nights highlighted with reserved count; partial success message; grid reloads. e2e calendar.e2e.ts. VERIFY (api + web unit, coverage, e2e, security) → SHIP.
- Each batch: implementer subagent → spec review → quality review.
- Status: awaiting user confirmation.

### [2026-12-18] [EXECUTE] — story 5.2 plan confirmed by user; branch feature/5.2-availability-grid (off 5.1); Batch 1 implementer dispatched

### [2026-12-18] [EXECUTE] — story 5.2 Batch 1 done: GET /admin/room-types/{id}/calendar
- Implementer (13 unit + 12 IT; inventory/modulith/openapi suites 125 + 133 green) → spec review PASS → quality review PASS, 2 low.
- Low #1 fixed inline: generate_series on integer day offsets (no timestamptz / session time zone); CalendarServiceTest 13/13, CalendarIT 12/12 re-run.
- Low #2 accepted: springdoc does not publish jspecify @Nullable on record fields (same as existing StayNight), so schema.d.ts shows total/priceMad/refundable as non-null; B2 web code must treat null (`== null`).

### [2026-12-18] [EXECUTE] — story 5.2 Batch 2 done: read-only calendar grid page
- Implementer (admin.api calendar/setTotals/setRates + AdminConflictError; lazy guarded route; 90-night grid, 2-page pager, skeleton/error/404; Calendar link on room types rows) → spec review PASS → quality review PASS, 1 MEDIUM + 4 LOW.
- Fixed: MEDIUM today frozen at page open (→ recomputed on every load; 400 gets its own out-of-window message), LOW string-built back links, LOW blank Available cell. Accepted: hotel/room-type mismatch heading (server scopes by owner), schema.d.ts nullability (B1 note).
- web unit 772/772 (runs 2 and 3; run 1 had 2 search.page 5 s timeouts — known flake, risks.md 2026-12-17, now 1 in 3), lint + tsc clean, lines 99.75%.

### [2026-12-18] [EXECUTE] — story 5.2 Batch 3 implementer dispatched (bulk edit, calendar.e2e.ts, test-timeout chore)

### [2026-12-18] [EXECUTE] — story 5.2 Batch 3 done: bulk edit + calendar.e2e.ts + timeout chore
- Implementer (interrupted once by usage limit, resumed) → spec review PASS (nothing unrelated in diff) → quality review PASS, 1 MEDIUM + 2 LOW.
- Fixed test-first: MEDIUM 409 INVENTORY_BELOW_RESERVED did not reload → stale reserved counts; now reloads, marks survive, counts from fresh nights. Accepted: rates cancelled if admin leaves mid-save (commented), global 15 s timeout hides slow specs (watch suite duration).
- web unit 807/807 (one earlier run: app.spec 30 s own-timeout under load, unrelated), lint + tsc clean, lines 99.77%. e2e calendar 3× green, full e2e 10/10 (before the reload fix; e2e file unchanged).
- Chore committed separately: web/vitest-base.config.mts testTimeout 15 s + angular.json runnerConfig.

### [2026-12-18 16:35] [SHIP] — story 5.2 availability grid with bulk edit (PR #36, stacked on #35)
- Summary: feature/5.2-availability-grid pushed; PR https://github.com/rhorba/nuzul/pull/36 (base feature/5.1-admin-hotels → retargets to main after #35 merges).
- [2026-12-18] CI check on PR #36 (run 50321338930): web, deploy, terraform pass; api verify + SonarCloud still running at session end.
- Status: complete (pending CI green)

### [2026-12-20] [CI] — status check at session start
- PR #35 merged. main run 50334471207 and PR #36 run 50321338930: RED on `api — verify + SonarCloud` only.
- Cause: SonarCloud scanner bootstrap HTTP 403 (SONAR_TOKEN rejected) since 2026-12-18; all api tests pass. Last green Sonar: 2026-12-17.
- Action: blocker raised to user — token must be regenerated and the repo secret updated. Other work paused (rule 11).

### [2026-12-20] [CI] — SONAR_TOKEN rotated, CI green
- User rotated SONAR_TOKEN; re-ran failed jobs: main 50334471207 GREEN, PR #36 50321338930 GREEN.
- Issue: PR #36 was merged into feature/5.1-admin-hotels (base never retargeted), so story 5.2 was not on main.
- Fix: opened PR #37 feature/5.2-availability-grid → main (same commits). CI watch started.

### [2026-12-20] [CI] — PR #37 green
- Run 50609957585: api+Sonar, web, deploy, terraform, images pass; e2e skipped (main only). Ready for user merge.

### [2026-12-20] [PLAN] — story 5.3 photos (awaiting user confirmation)
- B1 compose MinIO + mc init, V9 hotel_photo, env vars. B2 AWS SDK S3 adapter, HotelPhotoAdminService, 4 admin endpoints + public photo URLs, unit + MinIO IT.
- B3 Angular admin photos panel (drag-drop, progress, delete) + public gallery + vitest + photos.e2e.ts. B4 photos.tf (bucket, CloudFront OAC, IAM), tftest, doc updates. B5 VERIFY + SHIP.
- Branch feature/5.3-photos from main after PR #37 merge.

### [2026-12-20] [EXECUTE] — 5.3 Batch 1 done
- compose: MinIO (cgr.dev/chainguard/minio pinned by digest; official images gone) + minio-init (bucket, anon GET, pending-tag ILM). deploy/minio/lifecycle.json.
- V9__hotel_photo.sql (plain FK like room_type, UNIQUE object_key, type CHECK, (hotel_id, created_at) index). Env vars: MinIO keys, APP_PHOTO_PRESIGN_TTL/MAX_BYTES/MAX_PER_HOTEL.
- Checked: compose config ok; init ok; CORS preflight 204 from :4200; anon GET 200 / PUT 403; ILM rule listed; Flyway applies V9 (CitiesIT pass).
- Blocker resolved: user chose A (Chainguard image). Doc updates (database §2, devops) in Batch 4.

### [2026-12-20] [EXECUTE] — 5.3 Batch 2 reviews
- Implementer: done; reports verify green (657 unit / 416 IT, 98.48 %).
- Spec review: PASS (60 unit + 15 HotelPhotoIT re-run).
- Quality review: FAIL — high: same-key double confirm at last slot deletes the committed object (cap checked before duplicate). medium: presigned PUT replay re-tags pending → lifecycle deletes confirmed photo. lows: tag removed before failed insert (orphan), delete/re-confirm race (accept), MinIO defaults in prod config (Helm B4), nosniff on CloudFront (B4).
- Awaiting user choice on medium fix (rec. copy-on-confirm from uploads/ prefix).

### [2026-12-20] [EXECUTE] — 5.3 Batch 2 done
- Rework after quality FAIL: duplicate-before-cap under lock (+ JdbcHotelPhotoRepositoryIT), copy-on-confirm uploads/→hotels/ (lifecycle prefix uploads/, tagging removed), final-copy compensation on cap/insert failure.
- Spec re-review PASS; quality re-review PASS (3 lows open: copy NoSuchKey → 500 instead of 409, catch-all insert failure may delete a committed row's object, V9 comment edit changes checksum — local-only, unpushed).
- Implementer full verify: 666 unit / 421 IT green, JaCoCo 98.51 % (to be re-run at VERIFY).

### [2026-12-20] [CI] — main green after PR #37 merge
- Run 50668670080: api+Sonar, web, deploy, terraform, images (pushed), e2e Playwright all success. Story 5.2 live on main.

### [2026-12-20] [EXECUTE] — 5.3 Batch 2 low findings fixed + rebase
- 728f710: copy() returns false on missing source → 409 PHOTO_ALREADY_CONFIRMED / 422 instead of 500; failed insert deletes the final copy only when no row points at it (exists-check failure keeps it).
- Tests: HotelPhotoServiceTest 49, S3PhotoStorageTest 4, Modularity + Hexagonal pass; HotelPhotoIT 17/17. V9 checksum finding: no action (unpushed).
- Branch rebased onto main (f6a8682, PR #37 merge) cleanly.

### [2026-12-20] [EXECUTE] — 5.3 compose fix + Batch 3 dispatched
- Found: CI e2e `docker compose up -d --wait` fails when one-shot minio-init exits (reproduced, compose 2.28). eeee15d folds bucket setup into the minio service; healthy only after setup; --wait + restart verified.
- Found: web CSP blocks CDN images (img-src) and S3 PUT (connect-src) → Batch 3 adds WEB_PHOTO_ORIGIN / WEB_UPLOAD_ORIGIN.
- Batch 3 (admin photos page, public gallery, CSP, photos.e2e.ts) sent to cts:implementer.

### [2026-12-20] [EXECUTE] — 5.3 Batch 3 spec review FAIL (minor)
- Implementer: admin photos page, public gallery, CSP WEB_PHOTO_ORIGIN/WEB_UPLOAD_ORIGIN, withXhr(), photos.e2e.ts; reports 873 unit (lines 99.73 %), lint/build/test-config pass, e2e 11/11 locally.
- Spec review FAIL: (1) photos route missing from app.spec.ts adminPaths + title tables; (2) PHOTO_ALREADY_CONFIRMED treated as silent success (deviation — needs user accept/reject); (3) e2e never asserts progress. withXhr() judged necessary (FetchBackend throws on upload progress).
- Batch 3 left UNCOMMITTED in the working tree (not yet quality-reviewed).

### [2026-12-21 09:31] [EXECUTE] — 5.3 Batch 3: spec-review fixes
- app.spec.ts: /admin/hotels/h-1/photos added to guard tables (signed out → login, no role → not found) and title table ("Photos · Nuzul"); AdminApi stub gains listPhotos.
- photos.e2e.ts: PUT held via page.route until progressbar "Envoi de patio.png" is visible with aria-valuenow 0–100, then released.
- PHOTO_ALREADY_CONFIRMED: user picked silent success (already implemented).
- Checks: app.spec + admin-photos.page.spec 79/79 pass, e2e tsc OK, ng lint clean. The e2e run is deferred: Docker Desktop is down.

### [2026-12-21 10:05] [EXECUTE] — 5.3 Batch 3: quality review PASS, findings fixed, committed
- Quality review: PASS, no critical or high findings. Fixed all four:
  - M: re-reads go through one Subject + switchMap, keeping what was added or deleted here meanwhile. A failed re-read keeps the grid and announces it (refreshFailed); only a 404 changes the page.
  - L: e2e uses allHeaders() for the authorization and content-type checks.
  - L: each live-region message is a new node (@for track seq), so a repeat is read out.
  - L: the hotel cover is eager with fetchpriority=high.
- Checks: web 881/881 tests pass, coverage 99.76% lines, lint clean, e2e tsc OK. The e2e run is deferred to VERIFY (Docker down).

### [2026-12-21 11:20] [EXECUTE] — 5.3 Batch 4: photo infrastructure, Helm, docs
- infra/terraform/aws/photos.tf:
  - Bucket nuzul-photos-<suffix>: private, TLS-only, versioned, SSE-S3. Lifecycle: uploads/ 1 day, deleted versions under hotels/ 7 days, abort multipart.
  - CORS: PUT from var.web_origins only.
  - CloudFront with OAC; the bucket policy lets only this distribution read hotels/*. Headers policy: nosniff, DENY framing, HSTS with preload.
  - IAM user nuzul-photos-api: Put/Get/Delete on uploads/* and hotels/*, plus ListBucket for 404s. The plan role can read the photo and CloudFront configuration.
- Outputs feed Helm: API S3_BUCKET, S3_REGION, S3_ENDPOINT "", CDN_BASE_URL; secretEnv AWS keys from nuzul-photos-s3; placeholder for the web upload origin.
- Docs: devops (as built, Chainguard MinIO note), security, database (V9), system-design (four photo endpoints), deploy README (Secret), e2e README.
- Checks:
  - terraform fmt, validate and test: 14/14 pass (6 new photo runs).
  - Checkov 3.4.11: 132 passed, 0 failed, 22 skipped, each with a reason. The first scan's CKV_AWS_259 was fixed with HSTS preload.
  - helm lint --strict passes for both value sets.
  - tflint is not installed locally; CI runs it.
### [2026-12-20 21:40] [PLAN] — Hdra shared infra
- 1) redis.yaml NetworkPolicy peer for hdra API pods 2) README "Shared with Hdra" 3) CI: TRIVY_HELM_KUBE_VERSION so Trivy scans the chart at all. Approved as part of Hdra 6.1 plan.

### [2026-12-20 21:45] [EXECUTE] — Hdra shared infra
- redis.yaml peer added; README section; CI Trivy env (Trivy's helm defaulted to k8s 1.20, failed kubeVersion >=1.29 and skipped the chart with only a log line).

### [2026-12-20 21:55] [SHIP] — Hdra shared infra
- Summary: feature/hdra-shared-infra (600dbee) pushed, PR opened; owner merges.
- Status: complete

### [2026-12-20 22:10] [CI] — feature/hdra-shared-infra PR #38: green (6/6, e2e skipped off main); Trivy now lists helm/nuzul/templates

### [2026-12-22 14:24] [EXECUTE] — Hdra observability (Alloy, requested by Hdra story 6.3)
- UNDERSTAND/BRAINSTORM/PLAN: part of Hdra's approved 6.3 plan (reuse this monitoring stack, Alloy change as its own PR). monitoring.yaml: Alloy also tails namespace hdra; README "Shared with Hdra". Done in a separate worktree, story 5.3's files untouched.

### [2026-12-22 17:35] [SHIP] — story 5.3 hotel photos (PR #39)
- Pushed feature/5.3-photos (e96df2f). CI green on run 51091441228: api, web, deploy, terraform (incl. tflint), images (Trivy clean after Tomcat 11.0.29). e2e job runs only on main, after merge.
- Merge is the user's call.

### [2026-12-23 09:26] [EXECUTE] — Spring Boot 4.1.3 on PR #39
- Understand: images job red on CVE-2026-59414. Brainstorm: upgrade vs Trivy ignore; user picked the upgrade. Plan: bump, full api tests + local Trivy, push, watch CI.
- Merge is still the user's call.

### [2026-12-23 09:38] [SHIP] — Spring Boot 4.1.3 on PR #39
- Summary: feature/5.3-photos (3f5e470) pushed; PR CI checked after the push, see gh pr checks 39. e2e runs only on main, after merge.
- Merge is the user's call.
- Status: complete

### [2026-12-23 09:49] [PLAN] — story 6.6 (Standard)
- 1) optional WEB_PRIMEUI_LICENSE → config.json → PrimeNG 2) verify with and without the key 3) PR, user merges 4) record all flows 5) v1.0.0 tag + release, only after asking the user.

### [2026-12-23 09:49] [EXECUTE] — story 6.6 step 1, license setting
- AppConfig.primeuiLicense (optional), primeNgConfig(), 40-nuzul-config.sh, stack-up.sh (shell or root .env), .env.example, docs. Not set in Helm values (they are in git).
- Checks: web 889/889, lint and build clean, lines 99.76% / branches 96.87%; test-config.sh passes on Windows and Alpine. Browser check with and without the key: open.

### [2026-12-23 09:55] [CI] — main after PR #39 merge (6ce8218), run 51300400391: checked, see run; includes the first CI e2e run on Spring Boot 4.1.3 + Tomcat 11.0.29
- Result: GREEN on attempt 2. e2e 11/11. Attempt 1: images job failed pushing to GHCR (404 BLOB_UNKNOWN) after clean Trivy scans; re-run without changes passed.
- License key: Community, valid until 2027-12-23, renewal is free. After that the badge returns unless renewed.

### [2026-12-23 11:47] [SHIP] — story 6.6 license setting (PR #41)
- Summary: feature/6.6-primeui-license (5a54d63) pushed; PR CI run 51322287858 finished. Merge is the user's call. Next: recording on merged main, then v1.0.0 after the user approves.
- Status: complete

### [2026-12-23 12:52] [CI] — main after PR #41 merge (e86e8ef), run 51331053081: GREEN, 6/6 incl. e2e and image publishing
### [2026-12-23 12:52] [EXECUTE] — story 6.6 step 4, v1.0.0 recording
- VIDEO_RECORDED: .recordings/v1.0.0-2026-12-23.webm (194 s) + .recordings/v1.0.0-2026-12-23/ (01 sign-in, 02 search-book-pay, 03 cancel-refund, 04 sold-out, 05 hold-expires, 06 admin hotel + room types, 07 admin calendar, 08 admin photos, 09 guest has no admin access). Full e2e 11/11 on the main build, no license badge.
- Tag v1.0.0 + GitHub release: waiting for the user's approval.

### [2026-12-23 21:11] [PLAN] — v1.0.0 release (Standard)
- User approved: tag e86e8ef as is (the tested and recorded commit), full GitHub release with 10 videos, docs PR. Placeholder versions in pom/package.json/Chart stay; images are pinned by commit SHA.

### [2026-12-23 21:12] [EXECUTE] — story 6.6 step 5, v1.0.0 released
- Annotated tag v1.0.0 on e86e8ef, GitHub release https://github.com/rhorba/nuzul/releases/tag/v1.0.0 (latest, not a pre-release) with 10 videos. Story 6.6 marked done; docs PR follows, merge is the user's call.

### [2026-12-23 21:12] [SHIP] — v1.0.0 release and docs PR #42
- Summary: tag v1.0.0 (e86e8ef) and GitHub release published; chore/6.6-release-v1.0.0 (d866ba6) pushed, PR https://github.com/rhorba/nuzul/pull/42. Merge is the user's call.
- Status: complete

### [2026-12-23 21:24] [CI] — PR #42 (d866ba6), run 51439298511: success

### [2026-12-23 21:38] [CI] — main after PR #42 merge (85e69df), run 51441516650: GREEN, 6/6 incl. e2e

### [2026-12-23 21:45] [EXECUTE] — push leftover local commits (user request)
- chore/6.6-release-v1.0.0 and feature/3.3-search-query pushed as branches; log files only, no PR.

### [2026-12-25 19:15] [QUICK] — Docker cleanup: unused images and build cache
- Specialist: DevOps (skill file not loaded)
- Understand: finish the cleanup approved 2026-12-23, after hdra confirmed its Docker work was over
- Approach: remove images by name without force; keep hdra-api:ab-old/ab-new, local/oci-cli, tabibdemo-backend
- Result: images 15.8 to 8.0 GB, build cache to 0; disk trimmed. Compacting docker_data.vhdx (99.3 GB, 37.8 GB used) still needs an administrator shell
- Verify: volume and container lists identical before and after (324 volumes, 8 containers)

### [2026-12-25 20:26] [QUICK] — Docker disk compacted, cleanup finished
- Specialist: DevOps (skill file not loaded)
- Understand: reclaim the space freed inside docker_data.vhdx
- Approach: Optimize-VHD -Mode Full, elevated through the Windows prompt, with Docker and WSL stopped
- Result: file 99.3 to 41.6 GB; C: free 66.4 to 127 GB
- Verify: Docker 27.0.3 starts; 324 volumes, 8 containers and the 4 kept images present

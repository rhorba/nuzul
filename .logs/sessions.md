# Session Log
<!-- Tracks session starts and ends for resumption -->
<!-- Format: ### [YYYY-MM-DD HH:MM] SESSION_START/SESSION_END -->


### [2026-11-16] Session 1 — project inception
**Context:** Owner asked for a hotel reservation app then a chat app, built with CTS, following Hayk Simonyan's
five-step system-design framework, using the stack of on-site/hybrid offers to fill CV gaps.
**Done:** LinkedIn scan (105 offers, 92 read, 53 Java) → gap file `../find a remote freelance job/market-gap-2026-11-16.md`.
BRAINSTORM gate answered: Balanced scope; chat frontend React; repos rhorba/nuzul + rhorba/hdra.
All 10 foundation docs drafted in `docs/` (CTS rule 13).
**Next:** owner approves docs → commit + push docs → Sprint 0. Then the same doc pass for hdra.

### [2026-11-16] SESSION_END
**Done:** owner approved the foundation docs ("ok do it"); repo rhorba/nuzul created (public) and docs pushed.
**Next (open Claude Code in this folder):** Sprint 0 per docs/stories-nuzul.md — 0.1 skeletons (Maven wrapper,
Spring Boot 3 + Modulith, Angular + PrimeNG), 0.2 compose.yaml, 0.3 CI + SonarCloud + Trivy, 0.4 measure RAM of the stack.
Needs from owner at Sprint 0.3: a SonarCloud account linked to GitHub (SONAR_TOKEN secret).

### [2026-11-17] SESSION_START — Session 2
**Resume from:** docs approved + pushed (2529245). Starting Sprint 0 (foundation code).

### [2026-11-17] SESSION_END
**Done:** Sprint 0 complete — api (Boot 4.1.2 + Modulith, 7 tests, 83% cov), web (Angular 22 + PrimeNG), compose (PG:5435, Redis, ES, Kafka, Keycloak realm, Mailpit),
CI (Sonar-ready, Trivy, GHCR multi-arch), README, RAM measured (≈3.1 GB idle; k3s plan ≈6 GB). PR #1 → main.
CTS plugin installed; fixed push-gate bug (rhorba/CTS branch fix/push-gate-command-filter, e7c1f8f, local only).
**Open for owner:** set SONAR_TOKEN secret; decide whether to push/PR the CTS hook fix.
**Next:** Sprint 1 — 1.1 Flyway V1 schema + InventoryIntegrityIT (docs/database-nuzul.md §3 is binding), then 1.2–1.5.

### [2026-11-18] SESSION_START
- Resumed from 2026-11-17 SESSION_END. Owner chose: continue Sprint 1, story 1.1.

### [2026-11-18] SESSION_END
**Done:** Story 1.1. V1 schema with pg_partman (premake 18, DEFAULT partition), custom image deploy/postgres (Debian gosu replaces the CVE-flagged upstream binary), Failsafe + merged JaCoCo (83.3%), InventoryIntegrityIT (10 tests). Spec and quality reviews PASS. PR #2, CI green.
**Open for owner:** merge PR #2; run `docker compose down -v` once locally (Alpine→Debian volume); SONAR_TOKEN still unset.
**Next:** story 1.2 Hotel/room-type CRUD (owner-scoped) + cross-hotel test. Remember story 1.3 must refuse nights beyond the 180-day window (keeps the DEFAULT partition empty).

### [2026-11-19] SESSION_START
- Resumed from 2026-11-18 SESSION_END. PR #2 merged; volume reset + SONAR_TOKEN done (activity log). Branch feature/1.2-hotel-roomtype-crud off main @ bdb9bf1.

### [2026-11-19] SESSION_END
**Done:** Story 1.2. Owner-scoped admin CRUD for hotels (/api/v1/admin/hotels) and room types (/api/v1/admin/hotels/{id}/room-types), hexagonal catalog module, Keycloak realm-role converter (proven through real bearer chain), problem+json with stable codes. 58 unit + 71 IT, line 98.4%. Spec + quality reviews PASS ×2. PR #3, CI green after S4502 CSRF suppression (owner choice A).
**Open for owner:** merge PR #3.
**Next:** story 1.3 bulk inventory + rates under /api/v1/admin/room-types/{id}/... — needs RoomTypeRepositoryPort.findByIdAndOwner (no hotelId) + a catalog @NamedInterface if inventory module checks ownership; refuse total < reserved; refuse nights beyond 180-day window; consider Persistable to avoid merge SELECTs on bulk inserts.

### [2026-11-19] SESSION_END (2)
**Done:** Story 1.3. PUT /api/v1/admin/room-types/{id}/inventory (single guarded upsert, all-or-nothing 409 INVENTORY_BELOW_RESERVED) and /rates (BigDecimal end to end); 180-day window in APP_TIME_ZONE keeps pg_partman DEFAULT empty; catalog.RoomTypeOwnership module API; URL-level admin role rule fixes GUEST-invalid-body 400→403 on all admin endpoints. 112 unit + 139 IT, line 99.2%. Reviews PASS ×4. PR #4 CI green.
**Open for owner:** merge PR #4. Heads-up: CI's newer JDK tzdata resolves Africa/Casablanca differently from local JDK 25 (tzdata 2026a) — consider updating the local JDK.
**Next:** story 1.4 reserve() guard + LastRoomConcurrencyIT + MultiNightAtomicityIT. Must: ordered `SELECT … ORDER BY night FOR NO KEY UPDATE` CTE + conditional UPDATE in one statement, rowcount == nights else rollback, 40P01 bounded retry, concurrency IT vs bulk upsert; extract shared IT support class first. Carry to 2.x: hold refuses nights with no rate row; cancel checks refundable before free_cancel_hours.

### [2026-11-19] SESSION_START (3)
- Story 1.4 on feature/1.4-reserve-guard, stacked on feature/1.3 (PR #4 not merged yet); rebase onto main before opening PR.

### [2026-11-19] SESSION_END (3)
**Done:** Story 1.4. InventoryReservations.reserve() (MANDATORY tx, 409 SOLD_OUT). Final guard: ordered FOR NO KEY UPDATE CTE + `SET reserved = l.reserved + :rooms, total = l.total`, guard on l, night range on r. Found & documented PG READ COMMITTED gotcha (CHECK evaluated on provisional snapshot-based row before EPQ) via 2 failed variants. Release gates LastRoomConcurrencyIT + MultiNightAtomicityIT, ReserveLockWaitIT, ReserveDeadlockFreedomIT (real regression guard), ReservePlanIT. 139 unit + 158 IT, line 99.3%. PR #5 CI green.
**Open for owner:** merge PR #4, then PR #5 (stacked). Sprint 1 remaining: 1.5 seed data.
**Next:** story 1.5 seed (6 cities, ~60 hotels, 180 days inventory) — must use the bulk APIs or respect window + ascending lock rules. Carry to 2.1: 40P01 retry around outer hold tx, refuse nights without rate, retarget gate 1 to "exactly 1 HELD", validate before tx. Carry to 2.4: release takes all columns from locked values (`reserved = l.reserved - n, total = l.total`).

### [2026-11-20] SESSION_START (4)
- Resumed from SESSION_END (3). Target: story 1.5 seed data.
- Found: PR #5 merged into feature/1.3-bulk-inventory-rates AFTER PR #4 merged, so story 1.4 (d6be4d4) is NOT on main.

### [2026-11-20] SESSION_END (4)
**Done:** Found story 1.4 never reached main (stacked PR #5 merged into 1.3 branch after #4) → PR #6 (1.4 → main), CI green. Story 1.5: seed module (DemoSeeder + SeedCatalog), 60 hotels / 6 cities / 180 room types / 32,400 priced nights via admin use cases; idempotent, window top-up on restart, admin edits kept, rates before totals, failure never blocks startup, default off. stockedNights read in inventory. Modulith named interfaces; Keycloak admin id pinned. 148 unit + 161 IT, line 99.5%. PR #7 CI green (after Sonar S8696 fix).
**Open for owner:** merge PR #6 FIRST, then PR #7. Recreate Keycloak container to pick up the pinned admin id.
**Next:** Sprint 2 → story 2.1 Hold (POST /reservations + Idempotency-Key). Carry to 2.1: 40P01 retry around outer hold tx, refuse nights without rate, retarget gate 1 to "exactly 1 HELD", validate before tx. Carry to 2.4: release takes all columns from locked values. Carry to 6.1: advisory lock / single-replica guard for the seeder.

### [2026-11-21] SESSION_END (5)
**Done:** Story 2.1 — POST /api/v1/reservations (GUEST), idempotent per (guest, key): Redis cache (fail-open) → PG key lookup → tx: price (SQL sum, unpriced = SOLD_OUT) → INSERT … ON CONFLICT reservation_idem DO NOTHING → reserve(); whole tx retried on 40P01/40001 (RetryTemplate). 422 IDEMPOTENCY_KEY_REUSED. Gates 1 (hold path) + 3 (incl. Redis down) green. Published catalog.BookableRoomTypes, inventory.StayPricing. Design doc idempotency updated. 174 unit + 180 IT, line 99.3%. PR #8 CI green.
**Open for owner:** merge PR #8.
**Next:** story 2.2 Confirm via PaymentPort / FakePaymentAdapter (card ending 0002 fails), payment OUTSIDE the hold tx; 410 HOLD_EXPIRED, 402 PAYMENT_FAILED.
**Carry:** 2.2/2.4 must never clear hold_expires_at on a row whose replay may be served from PG (or update replay mapping). 2.4 release takes all columns from locked values. 2.5 rate limits + active-hold cap. 3.1 outbox row in the hold tx. Low: Sonar S8786 regex in HoldIT:88; add hanging-Redis timeout test. 6.1 seeder single-replica guard.

### [2026-11-21] SESSION_END (6)
**Done:** Story 2.2 — POST /api/v1/reservations/{id}/confirm: tx1 begin payment (V2 payment_one_active) → charge outside any tx (idempotency key = payment id) → tx2 conditional HELD→CONFIRMED + capture; refund claims PENDING→REFUNDING before the provider, REFUNDED after (never refunds a captured payment). 402/410/404/409. New payment module + FakePaymentAdapter (*0002). Review HIGH (refund vs capture race) fixed + re-reviewed PASS. Redis health contributor disabled. 199 unit + 192 IT, line 99.3%. PR #9 CI green.
**Open for owner:** merge PR #9.
**Next:** story 2.3 Cancel with free-cancellation rule (rate.refundable + free_cancel_hours; refund flag; release inventory in same tx as status change, all columns from locked values per 2.4 carry).
**Carry:** 2.4 expiry job must use conditional HELD→EXPIRED (same semantics as confirmIfHeld), FOR UPDATE SKIP LOCKED, release inventory in same tx; never clear hold_expires_at. Reconciliation job for PENDING/REFUNDING payments (with Stripe adapter). Low: twin losing capture to refund claim answers 410; Sonar S8786 regex HoldIT:88; hanging-Redis test. 2.5 rate limits. 3.1 outbox rows (hold + ReservationConfirmed). 6.1 seeder single-replica guard.

### [2026-11-21] SESSION_END (7)
**Done:** Story 2.3 — POST /api/v1/reservations/{id}/cancel (HELD + CONFIRMED). V3 freezes the cancellation policy at hold (StayPricing.quote → CancellationPolicy). One tx: conditional → CANCELLED + InventoryReservations.release (inverse of reserve) + refund claim CAPTURED→REFUNDING when free; provider refund after commit (PENDING on error, resent on retry). PaymentPort.refund requires an idempotency key (review HIGH fixed, re-review PASS). 220 unit + 205 IT, line 99.2%. PR #10 CI green.
**Open for owner:** merge PR #10.
**Next:** story 2.4 expiry job (ShedLock, SKIP LOCKED) + HoldExpiryIT (gate 4: expired hold releases inventory exactly once with two schedulers racing). Reuse release() + a conditional HELD→EXPIRED; ONE reservation per tx (lock reservation row → its inventory), never batch-lock several reservation rows (deadlock with cancel); keep hold_expires_at.
**Carry:** Stripe adapter: refund key as Idempotency-Key header; reconciliation job for PENDING/REFUNDING. 2.5 rate limits. 3.1 outbox rows. Low: twin losing capture → 410; HoldIT:88 regex; hanging-Redis test; CancelIT static REFUND_KEYS. 6.1 seeder single-replica guard.

### [2026-11-21] SESSION_END (8)
**Done:** PR #10 (story 2.3) merged. Story 2.4 started: UNDERSTAND + BRAINSTORM (🟡 ShedLock 7.10.1 + per-reservation tx with SKIP LOCKED; 500 = per-run cap, not tx size) + PLAN written, awaiting the user's confirmation. No code yet.
**State:** branch feature/2.4-expiry (from main @ abbd6ad), local only; only .logs changed.
**Next:** confirm the 2.4 plan, then Batch 1 (ShedLock deps + V4__shedlock.sql + SchedulingConfig + app.expiry.* props) → Batch 2 (expiredHoldIds, ExpiryTransaction with FOR UPDATE SKIP LOCKED + conditional HELD→EXPIRED + release, HoldExpiryJob) → Batch 3 (HoldExpiryIT gate 4, races vs confirm/cancel, ShedLock wiring, docs).
**Carry:** one reservation per tx; keep hold_expires_at; Stripe refund Idempotency-Key; reconciliation job (PENDING/REFUNDING); 2.5 rate limits; 3.1 outbox; lows (twin 410, HoldIT:88 regex, hanging-Redis test, CancelIT static REFUND_KEYS); 6.1 seeder single-replica guard.

### [2026-11-22] SESSION_END (9)
**Done:** Story 2.4 executed + shipped: ShedLock (JDBC, DB time, V4), ExpireHoldsUseCase (one tx per hold, FOR UPDATE SKIP LOCKED, conditional HELD→EXPIRED + release), HoldExpiryJob; HoldExpiryIT (gate 4) + HoldExpirySchedulingIT + ExpireHoldsServiceTest. 227 unit + 211 IT, coverage 99.4%/92.1%. PR #11 open, CI green.
**State:** branch feature/2.4-expiry pushed; awaiting merge of PR #11.
**Next:** merge PR #11, then story 2.5 (rate limits) or 3.1 (outbox).
**Carry:** Stripe refund Idempotency-Key; reconciliation job (PENDING/REFUNDING, charges whose hold expired); 3.1 outbox; lows (twin 410, HoldIT:88 regex, hanging-Redis test, CancelIT static REFUND_KEYS); 6.1 seeder single-replica guard; local `mvn clean` blocked by OneDrive lock on target/ (consider moving repo out of OneDrive); Docker Desktop must be running for ITs.

### [2026-11-23] SESSION_END (10)
**Done:** Story 2.5 shipped on PR #12 (CI green, Sonar gate OK): shared Bucket4j/Redis limiter (fail-open, throttled logs, reconnect back-off, rediss TLS, shared ClientResources), 30 POST/min/guest on /api/v1/reservations/** → 429 RATE_LIMITED; exact 5-active-hold cap via per-guest advisory xact lock → 429 TOO_MANY_ACTIVE_HOLDS; IDOR traceability table in test strategy. 258 unit + 226 IT, 98.6% lines. CI: Sonar PR params now explicit.
**State:** PR #12 awaiting merge.
**Next:** merge PR #12 (closes Sprint 2), then 3.1 outbox.
**Carry:** 2.5 lows (advisory-lock lock_timeout; ActiveHoldCapIT barrier scope; interceptor non-JWT principal); SonarCloud GitHub binding may be broken (auto-config failed) — re-save binding in SonarCloud; Stripe refund Idempotency-Key; reconciliation job; prior lows (twin 410, HoldIT:88, CancelIT REFUND_KEYS); 6.1 seeder guard; OneDrive target/ lock; Docker Desktop must be running for ITs.
**Update (2026-11-23, end):** PR #12 merged (1f54fb1), main CI green → Sprint 2 complete. Local `main` is current; this log + the main-CI entry in activity.md are uncommitted and go in with the first commit of the next branch.
**Next session:** start story 3.1 (outbox → Kafka) on `feature/3.1-outbox` from main; Docker Desktop must be running.

### [2026-11-25] SESSION_END (11)
**Done:** Story 3.1 shipped on PR #13 (CI green, Sonar OK): B4 idempotent consumers (processed_event claim in handler tx, 3 retries → <topic>.DLT same partition, no exception message/stacktrace headers, placeholder notification listener) reviewed (spec r1 gap fixed; quality PASS, M1+4 lows fixed); B5 docs (ADR-4 as built, DB, system design, test strategy). 320 unit + 244 IT, 99.1% lines / 93.0% branches.
**State:** PR #13 awaiting merge.
**Next:** merge PR #13, then story 3.2 (next in Sprint 3).
**Carry:** keep consumer name "notification" in 3.4 (renaming replays topic); gauge scrape may block on exhausted pool; DLT any-partition fallback; 2.5 lows; SonarCloud binding; Stripe refund Idempotency-Key; reconciliation job; prior lows; 6.1 seeder guard; OneDrive target/ lock.

### [2026-11-25] SESSION_END (12)
**Done:** Story 3.1 shipped + merged (PR #13, main CI green). Story 3.2 (🟡) started on `feature/3.2-search-index` (local only, not pushed): B1 ES hotels index behind alias (55931c9) and B2 hotel-keyed catalog events + HotelPricesChanged + HotelSnapshots/MinPrices + V6 index (da05f6c), both spec + quality PASS. Owner decisions: ES 9.4.8 (Boot 4.1.2 client), ES health indicator off.
**State:** branch local, 2 commits ahead of main; no VERIFY/SHIP yet for 3.2.
**Next:** B3 — search CatalogEventsListener (consumer `search-indexer`, IdempotentConsumer, toggle off in tests; hotelId from payload never the Kafka key; never compare occurredAt; MinPrices.byMonth(ids, LocalDate.now(clock), 12)); POST /api/v1/admin/search/reindex PLATFORM_ADMIN, advisory try-lock → 409 REINDEX_IN_PROGRESS, createIndex → activePage → bulkIndex → switchAliasTo, deleteIndex on failure; while reindex holds the lock the listener also writes to the in-progress index (corrections.md). ITs must call ensureAliasExists() in setup (JVM-wide ES container). Then B4: ITs, docs (database §5 + V6, ADR, test strategy, security role table), VERIFY, push, PR, CI.
**Carry:** keep consumer name "notification" (3.4); gauge scrape on exhausted pool; DLT any-partition fallback; 2.5 lows; SonarCloud binding; Stripe refund Idempotency-Key; reconciliation job; 6.1 seeder guard; OneDrive target/ lock; Docker VM 7.6 GB is tight (one Postgres/Kafka per cached test context). Docker Desktop must be running for ITs.
### [2026-11-26] SESSION_START (13) — resume 3.2 at B3 (indexer listener + reindex endpoint)

### [2026-11-26] SESSION_END (13)
**Done:** Story 3.2 complete and shipped: PR #14 open, CI green @ ae89684. B3 indexer + reindex (fc59d71; quality r1 HIGH stale JPA catch-up fixed with lock on dedicated connection + IT proving it), B4 hardening + docs (bc8f76b: alias self-heal, outage WARN, orphan cleanup, transient-DB retry; database §5, ADR-7, security role table, test strategy), CI tz fix (ae89684). Owner decisions: catch-up after swap; retry ES outages unbounded; all four B4 leftovers.
**Next:** owner merges PR #14 → check main CI. Then next story per docs/stories-nuzul.md (search query API likely 3.3).
**Carry (3.2 lows):** heal during reindex can fail the swap + heal WARN should say "run reindex"; QueryTimeoutException unbounded if statement_timeout added; remove_index must_exist(false); HotelSearchIndexIT leaves 2 test indices; setRetryListeners replaces (no add API in spring-kafka 4.1.2); Casablanca-zone tests are tzdata-sensitive (prefer fixed offsets). Older carries unchanged: keep consumer "notification" (3.4); gauge scrape on exhausted pool; DLT any-partition fallback; 2.5 lows; SonarCloud binding; Stripe refund Idempotency-Key; reconciliation job; 6.1 seeder guard; OneDrive target/ lock; Docker VM 7.6 GB tight.

### [2026-11-27] SESSION_START (14)
- Resumed from session 13. PR #14 merged (22b2380), main CI green. Branch feature/3.3-search-query cut from main.

### [2026-11-27] SESSION_END (14)
**Done:** Story 3.3 UNDERSTAND/BRAINSTORM (🟢 + price sort)/PLAN approved. B1 committed 401518b (StayAvailability, SearchableRoomTypes, resilience4j 2.3.0; spec+quality PASS). B2 code written (uncommitted): HotelSearchQuery + ES adapter, CircuitBreakingHotelSearchQuery, SearchBreakerConfig/Properties, SearchService, SearchCriteria (rooms ≤9, ≤30 nights, 10k window), per-room-type price filter; spec PASS, quality FAIL.
**Next:** inspect uncommitted B2 tree (fix round stopped mid-way) → finish the 6 quality findings (month-crossing prefilter, index_not_found → unavailable, app.search.query-timeout 1s, maxPrice+0.005, timer in finally w/ outcome tag, half-open/slow-call tests) → re-run quality review → commit B2 → B3 (controller permitAll + validation, SearchIT incl. ES down, docs ADR-8) → VERIFY → SHIP.
**Carry:** public search not rate-limited (ingress, Sprint 6) → add to risks; no hotel(city,name,id) index for fallback (YAGNI); 3.2 lows unchanged.

### [2026-11-28] SESSION_START (15)
Resuming 3.3 EXECUTE: B2 quality fix round (working tree unverified) → re-review → commit → B3.

## SESSION_END 15 — 2026-11-29
- Done: story 3.3 B2 + B3 (ES query with 1s bounded async timeout, circuit breaker + Postgres fallback, public GET /api/v1/search with validation, SearchIT, ADR-8). VERIFY: 431 unit + 322 IT, coverage 98.2%. PR #15 open, CI green after fixing a date-dependent bug in ReserveDeadlockFreedomIT (nights crossed a monthly partition).
- Next: review/merge PR #15 (user), then story 3.4. Open items: no app-level rate limit on search (Sprint 6 ingress), pool-release-after-cancel test, midnight flake risk in SearchIT "today accepted".

### [2026-11-30] SESSION_START (16)
- Resumed from session 15. PR #15 merged (b160c1d). Branch feature/3.4-notifier cut from main. Story 3.4 Notifier, Standard track.

### [2026-11-30] SESSION_END (16)
**Done:** Story 3.4 shipped: PR #16 open, CI green. Owner picks: 🔴 email outbox (V7) + ShedLock sender; Confirmed/Cancelled/Expired emails; bilingual FR+EN; skip superseded (SKIPPED). B1 2cd9ac7, B2 08d6827 (2 quality fix rounds), B3 a1df864 (Logback masking: quality caught a regex StackOverflowError, fixed before commit). VERIFY: 531 unit + 341 IT, coverage 98.25% (run 1 failed on Docker memory; freed other projects' containers on owner request, volumes kept).
**Next:** owner merges PR #16 → check main CI → Sprint 3 retro → Sprint 4 (4.1 Angular shell, PrimeNG preset, i18n, OIDC login).
**Carry:** SMTP STARTTLS for prod (Sprint 6, risk); FAILED-email runbook/alert (risk); masking over-masks a key glued to an address; JSON logging needs its own masking; V7 edited pre-push (local DBs that ran old V7 → flyway repair); test suite holds ~15 contexts' containers (~5 GB) — Docker VM 7.6 GB is the limit (consider spring.test.context.cache.maxSize); earlier carries unchanged (search not rate-limited, pool-release-after-cancel test, SearchIT midnight flake, 3.2 lows, SonarCloud binding, Stripe refund key, reconciliation job, 6.1 seeder guard).

### [2026-12-01] SESSION_START (17)
- Resumed from session 16. PR #16 merged (5dde80c), main CI green (46537772482). Sprint 3 retro logged. Story 4.1 on feature/4.1-angular-shell, Standard track (auth).

### [2026-12-01] SESSION_END (17)
**Done:** Sprint 3 closed (retro). Story 4.1 shipped: PR #17 open, CI green. Owner picks: 🟡 runtime config.json + Transloco + in-memory OIDC with silent sign-in + full tokens/dark mode/fonts; dev env defaults. B1 runtime config (+ fixed nginx dropping security headers), B2 tokens/dark/shell, B3 FR/EN + Keycloak login locales, B4 OIDC via implementer (spec FAIL→PASS: post-login navigation race; quality FAIL→PASS: CSP frame-src lacked 'self' — silent renew blocked in the image), B5 browser check on ng serve and on the image under CSP, docs. VERIFY: web 167 tests, 99.69% lines; RealmRoleWiringIT 2/2.
**Next:** owner merges PR #17 → check main CI → story 4.2 (search + results + filters; generate API types with openapi-typescript per architecture §4).
**Carry:** SPA silent sign-in needs same-site Keycloak in prod + prod origins on the nuzul-web client (Sprint 6, risk); security doc deviation: iframe renew instead of refresh tokens (documented); roleGuard gives no feedback if Keycloak is down (when a route uses it, Sprint 5); dev-tooling advisories (cross-spawn via eslint, typescript-eslint) → chore PR; another local project on :4200 leaves stale tokens in localhost:4200 localStorage (not ours, harmless); web budget warning 800 kB; avoid `git stash -u` in this OneDrive checkout (pop fails with Permission denied); earlier carries unchanged (STARTTLS, FAILED-email ops, test-suite Docker memory, search rate limit, …).

### [2026-12-01] SESSION_END (17, continued)
**Done since 4.1 ship:** PR #17 merged (03a53c1), main CI green. Story 4.2 on feature/4.2-search-results: owner picked 🟡 + city from a list. B1 88e29a7 (GET /api/v1/cities + OpenApiSnapshotIT), B2 78481c7 (openapi-typescript types + CI drift check, SearchApi, URL criteria, formatting). Nothing pushed yet.
**Next:** finish B3 (see activity.md 14:10 — form files written but uncommitted and untested), then B4, B5 (full api verify + web coverage, browser check with seeded API, docs: security §4 table add /api/v1/cities, ADR notes), push, PR.

### [2026-12-01] SESSION_END (18)
**Done:** B3 committed (af3cd4f: home search form, PrimeNG FR/EN locale sync). B4 results page implemented by the implementer (uncommitted, 267 tests green). Docs for cities endpoint and API types edited (uncommitted). Branch feature/4.2-search-results, nothing pushed.
**Next:** run spec review then quality review on B4 (`git diff --ignore-cr-at-eol` + untracked pages/search, search/hotel-card, search/search-filters), fix, commit B4 with docs; B5: full api `mvnw verify` + web coverage, browser check with compose stack + API (APP_SEED_ENABLED=true), VERIFY log, push, PR, watch CI.
**Carry:** bundle initial 755 kB (warning 800 kB); repo not formatted to its own .prettierrc (don't run prettier --write wholesale); earlier carries unchanged.

### [2026-12-02] SESSION_START (19)
- Resumed 4.2 B4: spec review dispatched on results page (pages/search, hotel-card, search-filters).

### [2026-12-02] SESSION_END (19)
**Done:** 4.2 B4 spec review (3 fixes, card link removed until 4.3 by owner) + quality review (dedupe load more, stars clamp); B5 verify (api 563+352, 98.2%; web 269, 99.89%; browser check FR/EN, filters, empty, invalid, degraded), FR plural fix; pushed, PR #18, CI green.
**Next:** owner merges PR #18 → check main CI → story 4.3 hotel page (re-add card "See rooms" link with stay query).
**Carry:** risks.md lows (filters price-error blocks checkboxes, live region/focus, guests/rooms +/- buttons unlabeled); bundle initial ~755 kB; Chrome screenshots time out (use a11y tree); don't prettier --write wholesale.

### [2026-12-02] SESSION_END (20)
**Done:** 4.2 merged (PR #18), main CI green. 4.3 brainstorm → 🟡 (owner), plan B1–B4 confirmed. B1 public GET /api/v1/hotels/{id} implemented (resumed after usage limit), spec + quality PASS, fixes (/hotels/* one segment, HEAD, HotelPage* schema names), committed b02b9ca on feature/4.3-hotel-page. Nothing pushed.
**Next:** B2 Redis 30s cache fail-open (implementer + reviews) · B3 web /hotels/:id page + restore card "See rooms" link (stay query) · B4 full verify, browser check, docs (system design/security route tables, test strategy, architecture module placement), VERIFY log, push, PR, CI.
**Carry:** last full mvnw verify was before the B1 review fixes (only HotelPageIT + OpenApiSnapshotIT re-run); room types per hotel uncapped (accepted); 4.2 lows in risks.md; Chrome screenshots time out (use a11y tree); compose stack still running; don't prettier --write wholesale.

### [2026-12-06] SESSION_START (21)
- Resumed from SESSION_END 20: owner said continue → 4.3 B2 Redis 30s hotel-page cache (fail-open), plan already confirmed.

### [2026-12-06] SESSION_END (21)
**Done:** 4.3 B2 Redis 30 s hotel-page cache (fail-open, hit takes no DB connection) + guests capped at 30 (owner) · B3 web /hotels/:id page + See rooms link (reviews: focus/flicker fixed) · B4 browser + Redis-down check, docs, VERIFY pass (api 98.34%, web 99.72%), pushed, PR #19, CI green.
**Next:** owner merges PR #19 → check main CI → story 4.4 (hold + 10:00 countdown + confirm, enable Reserve).
**Carry:** lows in risks.md (4.3 section); compose stack + API (seed) + ng serve still running locally; Chrome screenshots unused (a11y tree/JS works); don't prettier --write wholesale (CRLF tree).

### [2026-12-06] SESSION_END (21, continued — usage limit)
**Done since 4.3 ship:** PR #19 merged, main CI green. 4.4 🟡 plan confirmed (B1–B4). B1 GET /reservations/{id} committed 55b6549 · B2 Reserve flow committed 659210f · B3 hold + confirmation pages implemented, spec PASS, quality round 1 FAIL (high: unknown confirm outcome at expiry) → fixes done by implementer, UNCOMMITTED.
**Next:** run focused quality re-review of B3 round-1 fixes (pages/reservation-hold, reservation-view, hold-clock, styles.scss), verify `npx ng test --watch=false` + lint, commit B3. Then B4: browser run as local test guest (approve, decline, expiry), docs (security/system design/test strategy/architecture), VERIFY + coverage log, push, PR, CI.
**Carry:** branch feature/4.4-hold-confirm not pushed; no servers running (killed for memory); compose containers up; B2 low: status keeps notice instead of availability count; project-wide OpenAPI optional fields; don't prettier --write.

### [2026-12-07] SESSION_START (22)
- Resumed from session 21 end: 4.4 B3 round-1 fixes uncommitted. User: "lets cook" → continue. Quality re-review round 2 dispatched.

### [2026-12-07] SESSION_END (22)
**Done:** 4.4 B3 quality round 2 PASS + low fix, committed 93759af · B4 browser run (decline, approve, Back, email, expiry) pass · docs as built 8e5fb0b · VERIFY (Docker crash → restart → rerun pass) · pushed, PR #20, CI green.
**Next:** merge PR #20 (user), then story 4.5.
**Carry:** "Invalid PrimeUI License" badge (primeng 22, needs a chore); form returns if navigation is rejected after a successful confirm (low); B2 low: status keeps notice instead of availability count; project-wide OpenAPI optional fields; don't prettier --write; Docker Desktop at 8 GB runs out with compose + full IT suite: stop compose before `mvnw verify`.

### [2026-12-08 08:55] SESSION_END — story 4.5 shipped as PR #21 (CI green)
- Done: 4.4 merged (PR #20). 4.5 B1 list API (GET /reservations?scope&page&size), B2 My reservations page + header link + continue to payment, B3 cancel dialog with server-clock refund preview and outcomes, B4 browser run, docs, VERIFY (api 597 unit + 383 IT, 98.39% lines; web 601 tests, 99.74%), CI fix for JDK tzdata.
- Open: user to review/merge PR #21. Risks: Casablanca tzdata differs between JDK 21 and 25 (risks.md); dev-only npm advisories (typescript-eslint/minimatch/cross-spawn) worth a chore; PrimeUI license badge chore.
- Next: story 4.6 (Playwright E2E + video recording).

### [2026-12-08 15:20] SESSION_END — 4.6 shipped as PR #22
- Done: Playwright E2E (book, sold out, expired, smoke) on the prod web image via a same-origin proxy; CI job e2e on main; docs; CORS correction (same origin only, unused APP_CORS_ORIGIN removed). VERIFY: 3 consecutive green E2E runs, api 568+377 (98.39%), web 601 (99.74%).
- Next: user merges PR #22 → watch the first e2e run on main (artifact e2e-report). Open: minPrice after-paging search bug, PrimeUI license badge, dev npm advisories, tzdata risk, ~15 old "E2E Riad" hotels active in the local DB; story 6.5 (v1.0 video).

### [2026-12-09 09:45] SESSION_END — 4.6 complete, main green
- Done: PR #22 (4.6 Playwright E2E + CI job + CORS doc correction), PR #23 (e2e date picker race found by the first main run), PR #24 (web image build stage on $BUILDPLATFORM + images timeout; the multi-arch push had hung 6 h twice). Main run 48270837657: api, web, e2e, images all green.
- Pending: these log entries are uncommitted on main's working tree; commit them on the next story branch.
- Next: minPrice-after-paging search bug (recommended), PrimeUI license badge, dev npm advisories, tzdata risk, ~15 old "E2E Riad" hotels in the local DB, story 6.5 (v1.0 video).

### [2026-12-09 18:15] SESSION_END — Search minPrice fix shipped (PR #25)
- Done: ES min-price pre-filter on maxPriceByMonth (MonthlyPrices min+max, live mapping upgrade + stale-mapping retry); web "load more" on empty page with hasMore; book E2E min+max price; docs. Main green incl. e2e (run 48347955724).
- Deploy note: run POST /api/v1/admin/search/reindex once after deploying (old docs lack maxPriceByMonth).
- Open: E2E Keycloak sign-in flake (seen once locally, watch); e2e revealHotel settle on empty pages (low); PrimeUI license badge; dev npm advisories; tzdata risk; ~15 old "E2E Riad" hotels in local DB; story 6.5 (v1.0 video).
- Note: these log entries are uncommitted on main; carry them into the next branch.

### [2026-12-10 11:10] SESSION_END — minPrice fix + E2E helpers shipped; PrimeUI license planned
- Done: PR #25 (search minPrice fix) and PR #26 (e2e signIn waits 30 s for Keycloak; revealHotel settles on the search response) merged; main green incl. e2e (run 48514055424, images job re-run after a Maven Central 429).
- In progress: PrimeUI license badge, option A chosen (logged in decisions.md). Plan B1/B2 presented, NOT yet confirmed. Blocked on the user obtaining a free Community License key (primeui.dev/licenses/community); value goes in local .env as PRIMEUI_LICENSE, never committed.
- Next: user brings the key → confirm plan → B1 wiring (AppConfig.primeuiLicense optional, providePrimeNG license, 40-nuzul-config.sh + test-config.sh, .env.example, stack-up.sh, docs) → B2 verify (with/without key) → ship.
- Remaining list after that: dev npm advisories; tzdata risk; ~15 old "E2E Riad" hotels in local DB; story 6.5 (v1.0 video). Reindex-after-deploy stays a documented post-deploy step.
- Note: log entries since the PR #26 merge are uncommitted on main; carry them into the next branch.

### [2026-12-11] SESSION_START — resume PrimeUI license badge (option A)
- Context: plan B1/B2 presented 2026-12-10, not yet confirmed; waiting on PRIMEUI_LICENSE key. User said "continue".

### [2026-12-11] SESSION_END — dev npm advisories + tzdata guard shipped as PRs; PrimeUI skipped
- Done: PrimeUI license skipped (user). PR #27 chore/web-dev-advisories: npm audit 0 (was 1 critical + 8 moderate, dev-only), CI GREEN, awaiting merge. PR #28 chore/tzdata-guard (stacked on #27): TzdataCheck startup WARN when JVM tzdata < 2026c (Morocco permanent GMT since 2026-09-20), docs, risk resolved; local verify 588 unit + 387 IT (3 foreground chunks), 98.40% lines.
- CI: PR #28 api job RED from a Kafka container failure on the runner (exit 126); failed job re-run requested, NOT yet checked → first thing next session: `gh pr checks 28`; if red again, diagnose (rule 11).
- After #27 merges: retarget PR #28 to main.
- Next: stale "E2E Riad" hotels cleanup (Simple, plan confirmed; throwaway spec deleted — recreate: list GET /api/v1/admin/hotels, retireHotel each ACTIVE "E2E Riad*"); then story 6.5 (v1.0 video + tag).
- Machine notes: host RAM tight (15.7 GB); "hdra" containers stopped (start again with `docker start hdra-seaweedfs-1 hdra-kafka-1 hdra-redis-1 hdra-mongo-1 hdra-app-2`); something spawned repeated hdra Testcontainers earlier; long Maven runs must be foreground chunks or user-run. Local JDK 25.0.3 has stale tzdata — update it.
- Uncommitted: this CI entry + SESSION_END on chore/tzdata-guard; carry into the next branch.

### [2026-12-12] SESSION_END — PR #28 merged; E2E Riad cleanup; v1.0 order decided; story 6.1 shipped as PR #29
- Done: PR #28 retargeted + merged (user). 11 stale "E2E Riad" hotels retired via admin API (DB 0 ACTIVE, ES 0 docs). v1.0 decision B: 6.1 → 6.2 → 6.3 → 6.4 → 6.5. Story 6.1 (option B, no live deploy): deploy/helm/nuzul, deploy/platform (CNPG, ECK 9.4.8, Strimzi Kafka 4.3.2, Redis, Keycloak operator), deploy/argocd app-of-apps, deploy/validate.sh, CI job `deploy`, deploy/README.md, devops doc as-built. PR #29 CI GREEN, awaiting merge.
- Next: user merges #29 → story 6.2 Terraform. Open decision first: story 5.3 (photos presign S3/CloudFront) was never built → either add 5.3 or narrow 6.2 to the CNPG backup bucket (+ IAM). Then 6.3 observability (opens NetworkPolicies to Prometheus), 6.4 k6, 6.5 video + tag v1.0.0.
- Carries: pre-existing Trivy DS-0002 HIGH on deploy/postgres/Dockerfile (no USER); prod realm import + domain + cert-manager + keycloak-db secret before first sync; Argo Application health customization for waves; SMTP STARTTLS risk unchanged; shared config checksum restarts api+web together (low). Machine: Docker daemon gets "denied" from ghcr.io even anonymously (try `docker logout ghcr.io`); local helm 3.13 (pass --kube-version); Keycloak cold start can exceed stack-up's 60 s wait; host RAM tight — Claude Code reaped a background watch; local stack stopped (restart: docker compose up -d, then web/e2e/stack-up.sh).
- Uncommitted: these log entries on feature/6.1-helm; carry into the next branch.

### [2026-12-12] SESSION_END — paused at story 6.2 UNDERSTAND (user ended session)
- Done since previous entry: PR #29 merged (483d0b7), main CI GREEN (all 5 jobs incl. e2e + image push). Branch feature/6.2-terraform created from origin/main.
- Next: get answers to the two 6.2 questions (communications.md: scope A/B/C, real AWS apply or validate-only), then BRAINSTORM → PLAN for 6.2. Then 6.3, 6.4, 6.5.
- Local stack stopped (restart: docker compose up -d, then web/e2e/stack-up.sh). Carries as in the previous SESSION_END.
- Uncommitted: log entries on feature/6.2-terraform; carry into this branch's first commit.

### [2026-12-13] SESSION_END — story 6.2 shipped to PR #30 (CI green)
- Done: 6.2 scope A + comprehensive hardening (bootstrap + aws roots, KMS, replica, IAM, GitHub OIDC plan role, terraform test 10 runs, CI job terraform, cert-manager + Barman plugin Argo apps, backup manifests shipped OFF, docs + restore drill). Validate-only, no AWS account.
- Next: user merges PR #30 → check main CI → story 6.3 (OTel/Prometheus/Grafana/Loki), 6.4 (k6 spike), 6.5 (video + v1.0.0).
- Uncommitted: this SHIP/SESSION_END log entry (carry into the next branch).

### [2026-12-13] SESSION_END — paused in story 6.3 EXECUTE after Batch 3 (user ended session)
- Done this session: 6.2 shipped (PR #30 merged, main CI green incl. e2e). 6.3 🟡 Balanced: B1 (Prometheus endpoint, booking counters, http histogram, ECS logs via env), B2 (Boot OTel traces, Kafka + JDBC spans, V8 outbox_event.trace_parent + OutboxTracing, ObservationConfig noise filter), B3 (compose lgtm profile "observability", dashboard JSON, alerts.yaml + promtool tests, inventory_oversell_blocked_total).
- Tests: full mvn verify exit 0 (before the oversell counter); OversellBlockedMetricTest 4/4; TraceContinuityIT 2/2; promtool 4 rules / 6 tests pass.
- Next: B4 k8s — Argo apps kube-prometheus-stack 94.2.0, loki 7.7.0, tempo 3.2.1 (grafana-community), alloy 1.16.0; chart ServiceMonitor, PrometheusRule (.Files.Get files/alerts.yaml), dashboard ConfigMap (grafana_dashboard label), NetworkPolicy from monitoring ns, values-prod env (LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs, MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT, TRACING_SAMPLE); promtool in validate.sh/CI. Then B5: docs (system design: Boot OTel instead of agent; devops; deploy README; .env.example), VERIFY (full mvn verify + JaCoCo ≥80, validate.sh, local lgtm screenshot), SHIP.
- Uncommitted on feature/6.3-observability: all 6.3 work so far + these logs (nothing pushed).

### [2026-12-14] SESSION_END — story 6.3 shipped as PR #31 (CI green)
- Done: B4 k8s monitoring (Argo apps kube-prometheus-stack/Loki/Tempo/Alloy, chart ServiceMonitor/PrometheusRule/dashboard, NetworkPolicy, promtool in CI); B5 docs; VERIFY found 2 defects (orphan traces via no-op parent; ECS logs never wired) → fixed / plain logs by user decision; second VERIFY pass (993 tests, 98.37 %, live lgtm check, screenshot); SHIP.
- Next: user merges PR #31, then check main CI (incl. e2e). Before first cluster sync: Secret monitoring/grafana-admin. Follow-ups: Alertmanager receiver; e2e cold-Keycloak flake (first login after restart).
- Uncommitted: these log entries only (SHIP, SESSION_END).

### [2026-12-14] SESSION_END — story 6.4 paused in EXECUTE at a blocker (user ended session)
- Done this session: 6.3 B4 + B5, two VERIFY passes (fixes: no-op-parent orphan traces, security/Lettuce span noise; plain-text logs by user decision; 5xx panel), shipped PR #31 → merged; main CI green after re-running a Maven Central 429 on images. 6.4 🟡 Balanced: UNDERSTAND, BRAINSTORM (user: Balanced), PLAN (user: start), B1 harness, B2 spike ×3.
- Findings: (1) prod API pod OOM-killed at 512 Mi (~726 MiB RSS idle) → values.yaml limit 1Gi / request 768Mi / MaxRAMPercentage=50 (user A), validate.sh green. (2) Spike correctness perfect in 3/3 runs (10 held+confirmed, 490 SOLD_OUT, DB reserved == total, oversell 0) but reserve p95 13.2 / 11.9 / 5.7 s vs 500 ms: hold path queues on the hot-row lock while holding a pooled connection (pool 10, acquire wait up to 8.4 s). API at 890 MiB / 1 GiB after spikes.
- OPEN BLOCKER (awaiting user): A lock-free sold-out pre-check before the insert + guarded UPDATE (recommended; test-first + both reviews, system design §2 note, re-run spikes) / B bigger pool (not recommended) / C accept and document, A as follow-up.
- Next: user's pick → then B3 reads.js + idempotency.js runs (written, not yet run), B4 report docs/load-test-nuzul.md + devops memory table (1 Gi, measured figures) + test strategy, VERIFY, SHIP.
- Uncommitted on feature/6.4-k6-spike (nothing committed or pushed): load/ (run.sh, k6/spike|reads|idempotency.js, k6/lib/*), compose.yaml Kafka DOCKER listener, values.yaml memory, .gitignore load/results/, logs. Local results in load/results/ (ignored). Stack stopped (API container removed, compose stopped, volumes kept).

### [2026-12-15] SESSION_START — resume story 6.4 at the reserve-latency blocker
- Context: last SESSION_END (2026-12-14). User replied "yes" to continue; taken as the recommended option A.

### [2026-12-15] SESSION_END — story 6.4 shipped as PR #32 (CI partly pending)
- Done: blocker A (lock-free sold-out pre-check) built test-first, spec + quality reviews PASS, then measured and REVERTED (flash p95 3.31 s with vs 308 ms without). Real causes found: virtual-thread pinning on JDK 21 (→ spring.threads.virtual.enabled=false, user pick A) and burst queueing on pool 10. New reserve-rate.js gates reserve p95 at 15/s (77 ms) and 150/s (308 ms); spike gates correctness (10/490/0, p95 1.87 s reported). reads: search 53 ms, hotel 32 ms, 0 dropped, 812 MiB / 1 GiB. idempotency: 1 id. Report docs/load-test-nuzul.md; devops budget, test strategy, system design (rejected option d) updated. VERIFY pass (389 tests; RateLimitIT re-run alone after a Kafka Testcontainer flake), coverage 98.4 %. Commit 950658f, PR #32.
- CI at end: terraform, deploy, web pass; api verify + SonarCloud pending — check first next session (CTS rule 11: if red, fix before anything else).
- Local: compose stack stopped (volumes kept), load API container removed. load/results/ holds all runs (ignored).
- Next: confirm PR #32 CI green → user merges → story 6.5 (Playwright video, tag v1.0.0).

### [2026-12-16 09:50] SESSION_START — resume: PR #32 merged (08:44), CI green on PR; story 6.5 next

### [2026-12-16] SESSION_END — story 6.5 shipped as pre-release v0.9.0
- Done: cancel.e2e.ts + payWithTestCard (spec + quality PASS), 3×7/7 green e2e runs, web 605/605, PR #33 merged, main CI green incl. e2e. Tag v0.9.0 + GitHub pre-release with videos. Found: PrimeNG 22 "Invalid PrimeUI License" badge (no key) — user deferred.
- Versioning: v1.0.0 moved after Sprint 5 (story 6.6: license key, re-record, tag).
- Local: compose + e2e stack still running (stop: bash web/e2e/stack-down.sh; docker compose stop). .recordings/ ignored.
- Next: Sprint 5 (5.1 admin hotels/room types, 5.2 availability grid bulk edit, 5.3 S3 presigned photos) → 6.6.

### [2026-12-17] SESSION_START — Sprint 5, story 5.1
- Resumed from 2026-12-16 SESSION_END. Branch feature/5.1-admin-hotels off main b99bab4.

### [2026-12-18] SESSION_START — 5.1 SHIP logged (PR #35 green, unmerged); story 5.2 next

### [2026-12-18] SESSION_END — story 5.2 shipped as PR #36 (CI partly pending; user ended session)
- Done: 5.1 SHIP logged (PR #35 green, unmerged). 5.2 🟢 Simple: B1 GET /admin/room-types/{id}/calendar (27edd72), B2 calendar grid page (2c4564c), chore Vitest timeout 15 s (708f25e), B3 bulk edit + calendar.e2e.ts (9311e48). Every batch spec + quality PASS; fixes: tz-free generate_series, today recomputed per load, 409 reloads for fresh reserved counts.
- VERIFY pass: api 617 unit + 401 IT (IdempotentConsumerIT Kafka-container flake, re-run 7/7), web 807/807, e2e 10/10, coverage api 98.39 % / web 99.77 %.
- CI at end: web, deploy, terraform pass; api verify + SonarCloud running — check first next session (CTS rule 11).
- Next: user merges #35 then #36 (auto-retargets to main) → main CI incl. e2e → story 5.3 (S3 presigned photos, MinIO locally) → 6.6 (PrimeUI key, recording, v1.0.0).
- Follow-ups: springdoc doesn't mark @Nullable record fields nullable in OpenAPI; app.spec 30 s own-timeout seen once under load.
- Local: compose + e2e stacks stopped. Uncommitted: these SHIP/SESSION_END entries (carry into the next branch).

### [2026-12-20] SESSION_END — 5.3 photos: Batches 1–2 committed, Batch 3 in working tree awaiting fixes
- Done: SONAR_TOKEN rotated, main + #36 green; #36 had merged into the 5.1 branch → PR #37 to main, merged, main CI green incl. e2e (run 50668670080).
- 5.3 (Standard, SIMPLE presign→PUT→confirm, copy-on-confirm uploads/→hotels/): branch feature/5.3-photos rebased on main, local commits 06eef00 (MinIO compose, V9, env), 96610f4 (backend), 728f710 (race fixes), eeee15d (MinIO setup inside service for `up --wait`). Not pushed. Batch 2 spec + quality PASS.
- MinIO official images gone → cgr.dev/chainguard/minio pinned by digest (compose + Testcontainers).
- Batch 3 (frontend) UNCOMMITTED: spec review FAIL on 3 small items — add photos route to app.spec.ts guard/title tables; decide PHOTO_ALREADY_CONFIRMED silent-success (ask user); e2e assert progress bar visible/value. Then quality review, commit.
- Next: Batch 4 — photos.tf (bucket, CloudFront OAC + nosniff headers policy serving hotels/* only, S3 CORS for SPA PUT, IAM Put/Get/Delete on uploads/* + hotels/*), tftest, API Helm env (S3_ENDPOINT empty, S3_*, CDN_BASE_URL), docs (devops §113, security §56, database §2, system-design API rows, e2e README, Chainguard image note). Then VERIFY (full api verify ~25 min + web coverage + e2e) → PR → CI watch.
- Follow-ups: S3 outage → 500 on admin photo endpoints (no breaker); delete vs re-confirm race accepted.
- Local: compose stack running (incl. MinIO). Uncommitted: Batch 3 + .logs/.

### [2026-12-21] SESSION_START — resume 5.3 Batch 3 fixes (user: continue, option A)

### [2026-12-21 15:40] SESSION_END — story 5.3 photos, stopped in VERIFY
- Done: Batches 1-4 committed on feature/5.3-photos (06eef00..c65fa3e), NOT pushed. Web, Terraform, Checkov, Helm, audit all green. JaCoCo (partial run) 98.51% lines / 93.31% branches — not logged as gate coverage since the run errored.
- Blocked: local `mvnw verify` errors from Docker (502 / ES container dying) under memory pressure; e2e (photos.e2e.ts) not run. Dev compose stack stopped.
- Next: free memory or raise Docker Desktop memory, re-run `cd api && ./mvnw verify` alone, then `web/e2e/stack-up.sh` + `npm run e2e`; log VERIFY pass + coverage; push, open PR, watch CI (tflint runs there).
- Update 2026-12-21: created ~/.wslconfig (memory=10GB, swap=8GB); Docker now 9.7 GB. A 4th verify run was started then stopped at user request — steps 2-4 above deferred to next session.

### [2026-12-22 13:50] SESSION_START — resume 5.3 VERIFY (user: continue)
- The repo was found split between the OneDrive Desktop and C:\Users\moham\Desktop (interrupted folder move). Merged without overwriting, worktree link repaired, fsck clean, 790/790 tracked files. Backup: C:\Users\moham\nuzul-backup. Old folder left untouched.

### [2026-12-22 17:35] SESSION_END — story 5.3 verified and shipped to PR #39
- Done: repo recovered after the interrupted OneDrive move; api 671 + 421, web 881, e2e 11/11; Tomcat 11.0.29 for CVE-2026-118028; CI green.
- Next: user merges PR #39, then check the main-only e2e job (first e2e run with Tomcat 11.0.29). Keep C:\Users\moham\nuzul-backup and the old OneDrive Desktop folder until the user confirms everything is there.

### [2026-12-23 21:12] SESSION_END — v1.0.0 released
- Done: story 6.6 complete, tag v1.0.0 on e86e8ef, GitHub release with 10 videos.
- Next: user merges the docs PR from chore/6.6-release-v1.0.0. All planned stories are done. Keep C:\Users\moham\nuzul-backup and the old OneDrive Desktop folder until the user confirms everything is there.

### [2026-12-23 21:38] SESSION_END — v1.0.0 released, PR #42 merged, OneDrive move checked
- Done: all planned stories; main green incl. e2e. Old OneDrive Desktop and nuzul-backup compared with the current Desktop by name and size: no project file missing, only regenerable or empty files.
- Next: no planned work. The user decides whether to delete the old OneDrive Desktop folder and C:\Users\moham\nuzul-backup.

### [2026-12-23 22:00] SESSION_END — nuzul finished, Docker cleanup waiting
- Done: v1.0.0 released, all planned stories done, leftover local commits of all projects pushed.
- Next: Docker cleanup, approved by the user but not started. Wait until the hdra session has finished its Docker work, then delete the build cache and unused images (keep volumes) and compact the disk file from an administrator shell.
- Also open: tabib-ma CI is red on the security scan (react-router, Spring; needs the planned Boot 4 migration).

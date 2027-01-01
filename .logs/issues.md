# Issue Log
<!-- Tracks bugs, errors, blockers with status -->
<!-- Format: ### [YYYY-MM-DD HH:MM] BUG/BLOCKER/ERROR — Title -->


### [2026-11-17] BUG — CTS push-gate blocked every Bash command
- Cause: push-gate.sh never inspected the command; hooks.json `if: Bash(git push*)` let compound commands through.
- Fix: rhorba/CTS branch fix/push-gate-command-filter (e7c1f8f, local, not pushed) + 2 tests; owner copied fixed script into installed plugin.
- Status: resolved locally; PR to CTS pending owner OK.

### [2026-11-17 12:40] [VERIFY] — Sprint 0 foundation (api + web skeletons, compose, CI)
- Tests: 9 passed / 0 failed (api 7: Modulith, ArchUnit ×3, Testcontainers smoke ×2; web 2 Vitest)
- Coverage: api 83.3% lines (JaCoCo gate ≥80% met), web 100% lines
- Security: pass — Trivy images 0 fixable CRITICAL (web brotli fixed via apk upgrade); Trivy fs secret+misconfig 0 HIGH/CRITICAL; npm audit prod 0
- Lint: Spotless check + angular-eslint clean
- Status: pass

### [2026-11-17 12:50] [VERIFY] — RETROACTIVE: session-1 docs push (2026-11-16, logged before the CTS plugin existed)
- Tests: n/a — documentation only (10 foundation docs, no code)
- Verification: owner reviewed and approved all foundation docs ("ok do it", .logs/sessions.md 2026-11-16 SESSION_END)
- Coverage: n/a — documentation only
- Security: pass — no code, no secrets in docs
- Status: pass
- Note: recorded retroactively with owner approval (2026-11-17) so the push gate's VERIFY/SHIP count reflects history.

### [2026-11-18 10:30] [VERIFY] — Story 1.1 Flyway V1 + pg_partman + InventoryIntegrityIT
- Tests: 17 passed / 0 failed (surefire 7, failsafe 10)
- Coverage: 83.3% lines (JaCoCo merged unit+IT)
- Reviews: spec PASS; quality PASS (2 medium + 5 low, all addressed)
- Security: issues found — Trivy CRITICAL CVE-2025-68121 (Go stdlib crypto/tls, fixed in 1.24.13) in usr/local/bin/gosu of upstream postgres:16.16-bookworm; would fail CI images gate. Plus 25 HIGH in same binary.
- Status: fail

### [2026-11-18 10:45] [VERIFY] — Story 1.1 re-verify after gosu fix
- Tests: 17 passed / 0 failed (surefire 7, failsafe 10 incl. bgw-loaded check)
- Coverage: 83.3% lines (JaCoCo merged unit+IT)
- Security: pass — Trivy CRITICAL/HIGH 0 on nuzul-postgres (Debian gosu 1.14 replaces upstream Go 1.24.6 build; Debian tracker rates gosu stdlib CVEs not exploitable). Container PID 1 uid 999 (postgres).
- Reviews: spec PASS, quality PASS (findings addressed)
- Status: pass

### [2026-11-19 11:50] [VERIFY] — Story 1.2 hotel + room-type admin CRUD
- Tests: 58 unit + 71 IT passed / 0 failed (./mvnw verify: Spotless, ArchUnit hexagonal, Modulith ModularityTest, Failsafe, JaCoCo check)
- Security: pass — cross-owner/cross-hotel 404 tests with DB snapshots, owner never from body (mass-assignment test), GUEST 403 / no token 401 on every endpoint, realm-role mapping proven through real bearer filter chain (mutation-checked), input bounds (@Size/@Digits/@Max), no generic exception handler, no detail leak on 400s; no new dependencies; no secrets in diff.
- Reviews: spec PASS ×2, quality PASS ×2 (0 critical/high open)
- Status: pass

### [2026-11-19 12:15] [VERIFY] — CI fix: SonarCloud gate (java:S4502 CSRF) on PR #3
- Cause: CI run 44501525712 red; quality gate new_security_rating=4 from one issue, S4502 on csrf.disable() (pre-existing line counted as new after signature change). Tests/coverage in CI were fine (new_coverage 94.9%).
- Fix (owner chose A): @SuppressWarnings("java:S4502") + javadoc justification (stateless, Bearer header only, no auth cookies).
- Tests: 58 unit + 71 IT passed / 0 failed (local ./mvnw verify)
- Security: pass — CSRF not applicable to bearer-only stateless API; decision recorded in code.
- Status: pass

### [2026-11-19 14:45] [VERIFY] — Story 1.3 bulk inventory + rates
- Tests: 112 unit + 139 IT passed / 0 failed (./mvnw verify incl. Spotless, ArchUnit, Modulith, JaCoCo)
- Security: pass — ownership via catalog.RoomTypeOwnership before any write (404 cross-owner, snapshot-asserted); URL + method role layers (GUEST invalid body → 403, mutation-checked); upsert re-checks latest reserved under row lock, all-or-nothing 409; window keeps pg_partman DEFAULT empty; BigDecimal money; no new deps; no secrets.
- Reviews: spec PASS ×2, quality PASS ×2 (0 critical/high open)
- Status: pass

### [2026-11-19 15:00] [VERIFY] — CI fix: tzdata-dependent unit tests on PR #4
- Cause: CI run 44515874289 red; InventoryAdminServiceTest/RateAdminServiceTest fixed clock 2026-11-18T23:30Z in Africa/Casablanca → Nov 19 locally (Temurin 25.0.3, tzdata 2026a, +01:00) but Nov 18 on CI (Temurin 21.0.13, newer tzdata). Production code unaffected (follows JDK tzdata).
- Fix: unit tests use fixed ZoneOffset +01:00 (still proves "today" comes from the clock zone); ITs already pinned to local noon.
- Tests: 112 unit passed / 0 failed locally; full IT suite unchanged since last pass.
- Security: n/a (test-only change)
- Status: pass

### [2026-11-19 19:35] [VERIFY] — Story 1.4 reserve() guard + release gates 1–2
- Tests: 139 unit + 158 IT passed / 0 failed (orchestrator's independent ./mvnw verify; concurrency ITs 3× green by implementer, no flakiness)
- Security: pass — guard cannot oversell (predicate on locked values + CHECK backstop untouched), MANDATORY tx so it can't run outside the caller's transaction, no swallowed 23514, no new endpoints/deps, no secrets.
- Reviews: spec PASS; quality PASS round 2 (round 1 findings: false SOLD_OUT + pruning → fixed; blocker resolved by owner decision A)
- Status: pass

### [2026-11-20 21:40] [VERIFY] — Story 1.5 seed data
- Tests: 148 unit + 161 IT passed / 0 failed (./mvnw verify, Testcontainers PG16); DemoSeederTest re-run after order-test hardening 2/2.
- Security: pass — quality-reviewer PASS; stockedNights owner-checked (NOT_FOUND for others), not exposed over HTTP, parameterised SQL; seed default off; owner sub is a public realm id, no secrets.
- Review fixes: run() logs instead of aborting startup (midnight rollover); single-instance seeding documented (advisory lock carried to 6.1 Helm); rates-before-totals order test; default-off context test.
- Status: pass

### [2026-11-20 21:58] [VERIFY] — Story 1.5 Sonar S8696 fix
- Tests: SeedCatalogTest 5/5 + DemoSeederTest 2/2 pass (priceOn weekend/weekday cases covered); no other code changed since full verify (148 unit + 161 IT).
- Security: pass (no change in surface)
- Status: pass

### [2026-11-20 23:30] [VERIFY] — Story 2.1 Hold + idempotency
- Tests: 174 unit + 180 IT passed / 0 failed (./mvnw verify, Testcontainers PG16 + Redis 7.4). Gates: LastRoomConcurrencyIT (hold path) 2/2, IdempotencyIT 3/3, IdempotencyRedisDownIT 3/3, plus MultiNightAtomicityIT unchanged.
- Security: pass — quality-reviewer PASS (no critical/high). Guest only from JWT; key lookup filtered by guest_sub; Redis key unambiguous; logs carry no PII; GUEST role at filter + @PreAuthorize.
- Review fixes: null-safe hold_expires_at mapping; total > NUMERIC(12,2) → 400; Javadoc placement; readOnly note. Deferred: hanging-Redis (timeout) test.
- Status: pass

### [2026-11-21 14:30] [VERIFY] — Story 2.2 Confirm via PaymentPort
- Tests: 199 unit + 192 IT passed / 0 failed (./mvnw verify). ConfirmIT 7/7 (5x parallel → 1 capture, one provider idempotency key; expiry during charge → REFUNDED + 410), PaymentIT 5/5, ConfirmServiceTest 12, PaymentServiceTest 10.
- Security: pass — quality-reviewer: initial HIGH (refund vs capture race → confirmed + refunded) FIXED and re-reviewed PASS (claim PENDING→REFUNDING before provider call; capture boolean + tx2 rollback; now inside tx2). Medium (provider error after claim) FIXED with REFUNDING state. IDOR blocked (guest-scoped load), token never logged/persisted.
- Also fixed: Redis health contributor disabled (fail-open cache must not turn /actuator/health DOWN; seen as flaky 503 in NuzulApiApplicationTests).
- Open low: twin that loses capture to a refund claim answers 410 though its own hold may be valid (money consistent).
- Status: pass

### [2026-11-21 18:00] [VERIFY] — Story 2.3 Cancel with free-cancellation rule
- Tests: 220 unit + 205 IT passed / 0 failed (./mvnw verify). CancelIT 9/9 (incl. cancel during confirm's charge, 5x parallel = one release + one distinct refund key), InventoryReleaseIT 4/4 (40 concurrent reserve/release, no deadlock), CancellationPolicyTest 6, CancelServiceTest 9.
- Security: pass — quality-reviewer initial FAIL (HIGH duplicate provider refund calls) fixed via required refund idempotency key in the PaymentPort contract; re-review PASS. IDOR blocked (guest-scoped load), lock order reservation → inventory (ascending) → payment verified deadlock-free.
- Open low: CancelIT static REFUND_KEYS assumes sequential test methods (default). Carry: Stripe adapter must send the refund key as Idempotency-Key; 2.4 expiry one reservation per tx.
- Status: pass

### [2026-11-22 12:00] [VERIFY] — Story 2.4 Hold expiry (ShedLock + SKIP LOCKED)
- Tests: 227 unit + 211 IT passed / 0 failed (./mvnw verify; `clean` skipped: OneDrive lock on target/). HoldExpiryIT 5/5 (release gate 4), HoldExpirySchedulingIT 1/1, ExpireHoldsServiceTest 7/7; HexagonalArchitectureTest + ModularityTest green with the new adapter.in.scheduling package.
- Security: pass — inline review: all SQL parameterized; no new endpoint/auth surface; logs carry reservation ids only; run bounded by batch-size; lock order reservation → inventory as in cancel (20 cancels vs 2 runs, no deadlock).
- Open low: SKIP LOCKED means a hold whose row is locked by a long-running writer is retried next run (by design). ITs disable the job via src/test/resources/application.properties.
- Status: pass

### [2026-11-23 12:10] [VERIFY] — Story 2.5 rate limiting + active-hold cap
- Tests: 258 unit + 226 IT passed / 0 failed (full ./mvnw verify, BUILD SUCCESS; RateLimitIT, ActiveHoldCapIT, RedisRateLimiterIT, all 5 release gates green)
- Security: pass — Semgrep p/java + p/secrets on changed code: 0 findings; quality review: no critical/high (subject only from JWT, no bypass via path variants, advisory lock no deadlock path)
- Open lows: advisory-lock wait has no lock_timeout; ActiveHoldCapIT pg_stat_activity barrier counts all lock waiters; interceptor skips non-Jwt principals silently
- Status: pass

### [2026-11-24 13:10] [REVIEW] — 3.1 B3 relay quality review FAIL (round 1)
- HIGH: failure classification was a denylist → systemic non-retriable Kafka errors (bootstrap DNS ConfigException, authz) parked healthy rows → fix: allowlist record-level errors only
- MEDIUM: no per-run time budget → run can outlive ShedLock PT1M, concurrent relays interleave an aggregate → fix: run deadline
- LOW: markPublished inside send try; "TimeoutException: null" message; created_at = txn start (now()) → clock_timestamp()
- Carry: metrics gauge scrape can block on exhausted pool (prometheus not exposed yet)
- Status: sent back to implementer

### [2026-11-25 12:20] [VERIFY] — Story 3.1 outbox → Kafka (relay + idempotent consumers)
- Tests: 320 unit + 244 IT passed / 0 failed (full ./mvnw verify, BUILD SUCCESS; OutboxEventsIT, OutboxRelayIT, IdempotentConsumerIT, all 5 release gates green)
- Security: pass — Semgrep p/java + p/secrets on 31 changed main files: 0 findings; B2/B3/B4 quality reviews: no open critical/high; DLT exception message/stacktrace headers excluded (PII); event payloads carry no guest PII
- Open lows: gauge scrape may block on an exhausted pool (prometheus not exposed yet); DLT any-partition fallback (accepted deviation)
- Status: pass

### [2026-11-26 11:20] [VERIFY] — Story 3.2 ES hotels index, search-indexer, alias-swap reindex (B1–B4)
- Tests: full ./mvnw verify on final tree — 393 unit + 289 IT passed / 0 failed (spotless, Hexagonal, Modulith, JaCoCo gate green)
- Reviews: B3 spec PASS, quality PASS r2 (r1 HIGH stale catch-up fixed + IT proving it); B4 spec PASS, quality PASS (lows only)
- Security: pass — reindex PLATFORM_ADMIN via request matcher + @PreAuthorize (401/403 ITs); constant SQL, bound params; no payload/PII in logs or DLT; no secrets in diff (ES_PASSWORD from env)
- Status: pass
- Carry (lows): heal during reindex can fail the swap (retry) + heal WARN should say "run reindex"; QueryTimeoutException would loop if statement_timeout is ever set; leftover remove_index must_exist(false); HotelSearchIndexIT leaves 2 test indices in shared ES

### [2026-11-26 11:35] [VERIFY] — Story 3.2 CI fix (test-only clock zone)
- Tests: HotelDocumentAssemblerTest 3/3 locally; production code unchanged since full verify (393 unit + 289 IT)
- Security: pass (test-only change)
- Status: pass

### [2026-11-28 18:00] [VERIFY] — Story 3.3 GET /api/v1/search (B1–B3)
- Tests: 431 unit + 322 IT passed / 0 failed (`./mvnw -B verify`, incl. SearchIT 8, HotelSearchQueryIT 12, StayAvailabilityIT, SearchableRoomTypesIT, Modularity + Hexagonal)
- Security: pass — anonymous route is exact-path GET/HEAD only (others 401, tested); all params bounded, invalid → 400 even on degraded path; errors don't echo input; no secrets, no new dependencies. Open: no app rate limit (risk logged, Sprint 6 ingress).
- Reviews: B2 spec PASS / quality PASS r2; B3 spec FAIL→fixed / quality PASS (medium + 2 lows fixed).
- Status: pass

### [2026-11-29 06:05] [VERIFY] — CI fix: ReserveDeadlockFreedomIT heap-order precondition made robust
- Tests: 431 unit + 322 IT passed, 0 failed (full ./mvnw -B verify)
- Security: pass (test-only change)
- Status: pass

### [2026-11-29 06:20] [VERIFY] — CI fix v2: ReserveDeadlockFreedomIT nights pinned to one month (one partition)
- Tests: 431 unit + 322 IT passed, 0 failed (full ./mvnw -B verify)
- Security: pass (test-only change)
- Status: pass

### [2026-11-30] [ISSUE] — 3.4 email masking regex stack overflow (found in quality review, pre-commit)
- Severity: high. EmailMasker unbounded domain repetition overflowed the stack on long dotted input; Error escapes log calls. Status: fixing (bounded repetition + fallback placeholder).

### [2026-11-30] [VERIFY] — 3.4 full verify run 1 (a1df864)
- Tests: 531 unit passed; 341 IT, 0 failures, 2 errors (RealmRoleWiringIT context load: Docker "Status 500" starting Kafka for the last new test context).
- Cause: environmental, Docker VM 7.6 GB exhausted by ~15 cached test contexts (own PG/Kafka/Redis each) + ES + other projects' containers. No assertion failed.
- Security: diff review pass (logs carry ids only, no th:utext, no secrets; SMTP STARTTLS gap logged to risks for Sprint 6).
- Status: fail. Re-running after freeing Docker memory.

### [2026-11-30 21:15] [VERIFY] — Story 3.4 notifier (a1df864), full mvnw verify run 2
- Tests: 531 unit + 341 IT passed / 0 failed (spotless, Modulith, ArchUnit, JaCoCo checks met)
- Security: pass (diff review: PII only in reservation table + SMTP message, logs ids only + Logback masking, no th:utext, no secrets; risks logged: SMTP STARTTLS for prod, FAILED-email ops path)
- Status: pass

### [2026-11-30] [VERIFY] — Session 16 log-only commit (after 3.4 SHIP)
- Tests: n/a, the commit changes .logs/ only (no executable code); 3.4 code verified above and CI green on PR #16.
- Security: pass (no code, no secrets)
- Status: pass

### [2026-12-01 10:30] [VERIFY] — Story 4.1 Angular shell, tokens, FR/EN, OIDC login (B1–B5)
- Tests: web 167 passed / 0 failed (13 files, Vitest), lines 99.69% (325/326), branches 98.61%; web/nginx/test-config.sh all checks passed; api RealmRoleWiringIT 2/2 with the changed realm file; lint clean; prod build OK (718 kB raw / 157 kB gzip, under the 800 kB warning).
- Browser (Chrome, local Keycloak): sign in with S256 + ui_locales (en and fr), return to /hotels/42 with a clean URL, reload signs back in silently (~0.45 s), FR/EN switch updates lang/title/header, dark mode applies the dark tokens, sign out ends the Keycloak session (reload stays signed out). Repeated on the nginx image (port 4200): CSP served, silent sign-in works, no CSP violations in the console.
- Security: spec + quality reviews (2 rounds) PASS; tokens never in Web Storage (real-library test); interceptor origin/path match; open-redirect cases; CSP + hostile env tests; access log without query. npm audit: 0 in production deps; 8 in dev tooling (cross-spawn critical, Windows-only, via eslint; typescript-eslint moderate) — same versions on main, not in the image; logged, not fixed in this story.
- Status: pass

### [2026-12-01 10:30] [ISSUE] — web dev-tooling advisories (pre-existing)
- cross-spawn 7.0.6 (critical, command injection on Windows when spawning .bat) via eslint; typescript-eslint 8.72.1 → minimatch (moderate ReDoS). Dev/CI only, not shipped. Fix: bump typescript-eslint to ≥ 8.74 and refresh eslint's cross-spawn in a chore PR (or let Dependabot).

### [2026-12-01 10:56] [VERIFY] — Session 17 log-only commit (after 4.1 SHIP)
- Tests: n/a (only .logs/ changed; code verified in the 10:30 VERIFY, CI run 46624617738 green)
- Security: pass (no code change)
- Status: pass

### [2026-12-02 11:05] [VERIFY] — 4.2 search: cities endpoint, API types, home form, results page
- Tests: api mvnw verify 563 unit + 352 IT passed (JaCoCo 98.2% line); web 269 passed (99.89% lines), lint clean.
- Browser (ng serve + API APP_SEED_ENABLED=true + compose): FR results for Marrakech (10 hotels, per-room nightly label), stars=5 filter updates URL + results, empty state with Clear filters, invalid dates → translated alert + home link (EN, no API call), Elasticsearch stopped → reduced-mode notice, name order, amenity filter not applied (matches new text). Screenshots unavailable (Chrome renderer capture timed out); checked via accessibility tree. Load more not exercisable with seed (≤10 per city); covered by specs.
- Fixed during verify: FR "+1 autres" → "+{{count}} de plus".
- Found (carried, B3): PrimeNG input-number +/- buttons for guests/rooms have no accessible name.
- Security: npm audit --omit=dev 0 vulnerabilities; no innerHTML/bypassSecurityTrust; URL params bounded (quality review).
- Status: pass

### [2026-12-06 13:35] [VERIFY] — 4.3 hotel page: public endpoint, Redis 30 s cache, web page, See rooms link
- Tests: api mvnw verify 556 unit + 364 IT passed (JaCoCo 98.34% line, after B2 incl. B1 review fixes; B3 touched no api code); web 320 passed (99.72% lines, 96.64% branches), lint clean, build OK (initial 755.61 kB, hotel-page lazy 16.6 kB).
- Browser (ng serve + API APP_SEED_ENABLED=true + compose, a11y tree / JS, screenshots not used): results card "See rooms" carries checkIn/checkOut/guests/rooms only → Kasbah Ourika page, title "Kasbah Ourika · Nuzul", 3 room types priced, nightly breakdown, Reserve aria-disabled + "Booking opens soon."; guests=7 → all TOO_SMALL with nightly prices, status "No room is available"; reversed dates → translated message, no request; unknown id → "Hotel not found"; Update stay (rooms 2) → new history entry, totals for 2 rooms, header and title kept, focus on Rooms heading; FR switch (dates, MAD, labels, back link); Back → rooms=1 and the form re-prefilled.
- Cache: API first call 0.25 s, second 0.06 s, key hotel-page:v1:… TTL 27 s; guests=31 → 400. Redis stopped → 200 in 0.63 s (read + write timeouts, WARN lines, no stack); Redis restarted → entry written again.
- Found (carried, low): submit button and Sign in button show no name in the interactive a11y filter view (text content present; same as 4.2); page title on 404 falls back to "Hotel · Nuzul" (expected).
- Security: npm audit --omit=dev 0 vulnerabilities; no innerHTML/bypassSecurityTrust; hotel id encodeURIComponent in API URL; anonymous key space bounded (guests ≤ 30); Redis never authoritative.
- Status: pass

### [2026-12-07 14:50] [VERIFY] — 4.4 hold + confirm (B1–B3), docs
- Tests: api mvnw verify 590 unit passed, 371/376 IT passed, 5 errors = DemoSeederIT (3) + RealmRoleWiringIT (2) context load: Docker 500 starting apache/kafka:4.4.0 Testcontainer, then Docker engine down (`docker info` 500). Environmental, no 4.4 code in those tests. JaCoCo 98.36% line. Web 500 passed (99.82% lines), lint clean, build OK (initial 756.71 kB, hold page 14.43 kB, confirmation 8.01 kB).
- Browser run: pass (see activity 15:20 entry).
- Security: npm audit --omit=dev 0 vulnerabilities; no innerHTML/bypassSecurityTrust; card number never sent (token from last 4); own-reservation scope tested (404 for others).
- Status: fail — rerun the 2 ITs after Docker Desktop restarts

### [2026-12-07 15:05] [VERIFY] — 4.4 hold + confirm (B1–B3), docs (rerun after Docker restart)
- Tests: DemoSeederIT 3/3 + RealmRoleWiringIT 2/2 pass after Docker Desktop restart (the 14:50 errors were the Docker engine, not code). Total api 590 unit + 376 IT passed, JaCoCo 98.36% line; web 500 passed (99.82% lines), lint clean, build OK.
- Browser run: pass (activity 15:20 entry).
- Security: npm audit --omit=dev 0 vulnerabilities; no innerHTML/bypassSecurityTrust; card number never sent; own-reservation scope (404) tested.
- Carried (low): "Invalid PrimeUI License" badge (primeng 22, pre-existing since 4.2); form returns if navigation after a successful confirm is rejected.
- Status: pass

### [2026-12-07 15:45] [VERIFY] — Session 22 log-only commit (after 4.4 SHIP)
- Tests: n/a (only .logs/ changed; code verified 15:05, CI run 47904813264 green)
- Security: pass (no code change)
- Status: pass

### [2026-12-08 08:10] [VERIFY] — 4.5 my reservations list + web cancel (B1–B4)
- Tests: api mvnw verify (compose stopped) 597 unit + 383 IT passed / 0 failed; web 601 Vitest passed / 0 failed; lint clean; ng build initial 760.79 kB (+4.08 vs 4.4, header link).
- Browser run: pass (activity 07:35 entry).
- Security: npm audit --omit=dev 0 vulnerabilities; dev-only toolchain advisories (typescript-eslint/minimatch/cross-spawn) pre-existing, lockfile unchanged on this branch; list and cancel owner-scoped (another guest's rows never listed, cancel 404) tested; no innerHTML/bypassSecurityTrust.
- Accepted (low, documented): offset paging can shift a row when a hold expires between pages; page has no upper bound; failed cancel read twice (status + description, as hold page); reload after recheck 404/410 drops the refund line; dialog modality only checked manually (jsdom polyfill).
- Carried (low): "Invalid PrimeUI License" badge (primeng 22, since 4.2).
- Status: pass

### [2026-12-08 08:35] [VERIFY] — 4.5 CI fix: tzdata-independent ListReservationsServiceTest
- Tests: ListReservationsServiceTest 7 passed; full api unit suite (mvnw test) passed / 0 failed; spotless clean. Test-only change; IT and web unchanged since the 08:10 VERIFY.
- Security: pass (no production code change)
- Status: pass

### [2026-12-08] [ISSUE] — APP_CORS_ORIGIN documented but not implemented (found in 4.6 B1)
- security doc ("CORS allows only the SPA origin"), .env.example and devops doc name it; no Java code applies it. Same-origin deployments (ingress, ng serve proxy, e2e proxy) are unaffected; an absolute WEB_API_BASE_URL on another origin cannot work. Decision pending with the user.

### [2026-12-08] [ISSUE] — Search minPrice filtered after paging (found by 4.6 B2)
- GET /api/v1/search?city=Marrakech&minPrice=… returned {items: [], hasMore: true} when cheaper hotels filled page 1; the web shows "Aucun hôtel ne correspond à ces filtres" with no load more, so matching hotels on later pages are unreachable. Not fixed in 4.6 (E2E uses maxPrice only); needs its own bug fix. Status: open → RESOLVED 2026-12-09 (branch fix/search-min-price-paging: ES min-price pre-filter on maxPriceByMonth; web offers "load more" on an empty page with hasMore; book E2E uses min+max again).
- [2026-12-08] RESOLVED in 4.6 B3 (user decision: fix docs): same-origin only documented in security/devops/system-design docs; unused app.cors-origin and APP_CORS_ORIGIN removed.

### [2026-12-08 15:02] [VERIFY] — 4.6 Playwright E2E (B1–B3): specs, CI job, docs, CORS setting removal
- Tests: E2E 3 consecutive full runs on a freshly built API jar: 6 passed ×3 (2.5m, 2.4m, 2.5m), 0 flaky; web 601 passed (Vitest), lint clean, tsc -p e2e clean; api mvnw verify 568 unit + 377 IT passed, BUILD SUCCESS
- Note: first api verify run had 27 IT errors (Testcontainers ES/Postgres connections closed, contexts not loading) and one Vitest 5 s timeout while api verify, web tests and the full compose stack ran at once; both re-run green with compose partly stopped / machine idle. Environmental, no code change between runs.
- Security: npm audit --omit=dev 0 vulnerabilities; E2E credentials demo-only (documented: videos/traces in CI artifacts); proxy bound to 127.0.0.1; removing an unused setting changes no runtime behaviour (no CORS before or after)
- Status: pass

### [2026-12-08 18:59] [VERIFY] — e2e date picker race fix (main red after PR #22)
- Tests: e2e 3 consecutive full runs, 6 passed ×3, 0 flaky; tsc -p e2e + eslint clean (web src unchanged: 601 Vitest tests as at 15:02)
- Security: test helper only, no runtime code, no new dependency
- Status: pass

### [2026-12-09 09:14] [VERIFY] — web image native build stage + images job timeout
- Tests: local buildx multi-arch build (linux/amd64 + linux/arm64, docker-container builder, no push): exit 0 in 155 s, build stage ran once on linux/amd64, only the nginx stage per arch; ci.yml parses (images timeout 45)
- Security: same base images and contents; Trivy still scans the amd64 image in CI; no new dependency
- Status: pass

### [2026-12-09 17:30] [VERIFY] — Search minPrice fix (B1 API + index, B2 web + docs)
- Tests: API verify (B1, no API change since) 583 unit + 387 IT passed; web ng test all passed (604, incl. 4 new search page tests); eslint clean; tsc -p e2e OK; E2E 4 runs on rebuilt jar + web image: run 1 book failed at Keycloak sign-in (#username fill 15 s timeout, before any search step), then 3 consecutive green (incl. one from a cold restart) — 6/6 each.
- Live index: startup mapping upgrade added maxPriceByMonth to the existing local index (verified via _mapping).
- Security: npm audit --omit=dev 0 vulnerabilities; no new endpoints, inputs or auth changes; ES query built with the typed client (no string concatenation).
- Status: pass

### [2026-12-09 17:30] [ISSUE] — E2E sign-in flake: Keycloak login form not shown within 15 s (low)
- Seen once locally (book, first test after stack-up); not reproduced on a cold restart. CI retries once. Watch; if it recurs, give signIn's #username fill a longer timeout. Status: open (watch).
- Open low from B2 quality review: e2e revealHotel settles only on list growth, so an empty page with hasMore would stall to the toPass timeout (unlikely with PRICE..PRICE).

### [2026-12-10 09:55] [VERIFY] — E2E helpers: sign-in wait + revealHotel settle
- Tests: tsc -p e2e OK; eslint OK; E2E 3 consecutive runs from a cold stack, 6 passed each (no app code changed).
- Security: test code only; no credentials added (demo users from env.ts defaults, local only).
- Status: pass
- Resolves: E2E sign-in flake (2026-12-09, watch) and the revealHotel low from the minPrice B2 quality review.

### [2026-12-11 02:40] [VERIFY] — web dev npm advisories
- Tests: web 605 passed / 0 failed (29 files); lint clean; e2e tsc OK; production build OK
- Security: npm audit 0 (all deps) and --omit=dev 0 (was 9: 1 critical cross-spawn, 8 moderate css-what/minimatch)
- Status: pass

### [2026-12-11 05:30] [VERIFY] — tzdata guard (TzdataCheck)
- Tests: api 588 unit + 387 IT passed / 0 failed (3 chunked runs, see corrections.md); JaCoCo check met; TzdataCheck 22/22 lines
- Security: pass — no new endpoints, inputs or dependencies; startup check is read-only and never fails startup; logs only zone id + tzdata version
- Status: pass

### [2026-12-12 16:00] [VERIFY] — Story 6.1 Helm chart + platform + Argo CD
- Tests: deploy/validate.sh pass — helm lint --strict (values + values-prod) OK; helm template | kubeconform 0.8.0 -strict (k8s 1.31) 14/14 + 14/14 valid; platform + argocd with CRD schemas 17/17 valid. CI workflow parses; new job `deploy` (4 steps).
- Security: trivy 0.76.2 config deploy/ (skip deploy/postgres) HIGH/CRITICAL: 0 findings, exit 0. LOW/MEDIUM accepted and documented (deploy/README.md). Pre-existing DS-0002 HIGH on deploy/postgres/Dockerfile (no USER; official entrypoint pattern; uid 999 under CNPG) — carried, outside the gated scan. Secret grep of new files: none; secrets only by secretKeyRef/operator-created; images verified public multi-arch on GHCR at 5e2814a.
- Not verified: no live cluster install (option B, by design).
- Status: pass

### [2026-12-13 18:00] [VERIFY] — Story 6.2 Terraform + CNPG backup wiring
- Tests: terraform test bootstrap 2/2 + aws 8/8 pass (mock providers); mutation check (backup user widened to bucket/*) → caught, 7/8. deploy/validate.sh pass: helm lint ×2, chart 14/14 ×2, platform+argocd 21/21 with CRD schemas. terraform fmt -check + validate (both roots) pass; CI YAML parses.
- Security: Checkov 3.4.11 100 passed / 0 failed / 9 skipped (each justified inline; CKV_AWS_273 IAM user = documented off-AWS exception). tflint 0.66.0 + aws 0.50.0 clean. No secrets in repo/state: access key created outside Terraform; tfvars/backend.hcl/state git-ignored. OIDC trust limited to rhorba/nuzul main + pull_request, aud pinned; plan role cannot read backup objects, writes only .tflock.
- Not verified: real AWS apply, Barman plugin against a live cluster (validate-only by user decision).
- Status: pass

### [2026-12-14 11:20] [VERIFY] — Story 6.3 first pass (local lgtm run with e2e traffic)
- Tests: mvn verify 1028 passed / 0 failed, JaCoCo lines 98.4 %; validate.sh green (prod 17/17, platform+argocd 25/25, promtool 4 rules + tests); Trivy config deploy/ 0 HIGH/CRITICAL; e2e 6/6 against the API exporting to lgtm. Prometheus: held 3, confirmed 1, sold_out 1, expired 1, no ALERTS.
- Defect 1 (fixed): orphan root "query" traces in Tempo (ShedLock UPDATE every poll, 200+/h). A dropped scheduled-run observation stays in scope as a no-op, so ObservationConfig saw "a current observation" and kept the SQL. Fix: current != null && !current.isNoop(); ObservationConfigTest 4/4 (red before the fix).
- Defect 2 (open): LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs has no effect. logback-spring.xml (3.4 email masking) only wires the plain pattern appenders, as its own header says. The B1 claim "ECS JSON logs via env" was never tested; prod values set it.
- Security: no secret literals in the diff; Grafana login from Secret; /actuator not on Ingress.
- Status: fail

### [2026-12-14 11:27] [VERIFY] — Story 6.3 observability (second pass, after fixes)
- Tests: mvn verify exit 0 — 993 passed / 0 failed / 0 errors (137 report classes, stale reports cleared first), JaCoCo lines 98.37 %. ObservationConfigTest 8/8 (red before each fix).
- Fixes since first pass: no-op parent check for JDBC; security spans under dropped actuator calls dropped; Lettuce spans dropped (never parented); relay Kafka send under the dropped run kept (regression test). Logs: plain pattern (user decision), Alloy multiline + level regex, Grafana derived field on [traceId-spanId] (regexes checked on real lines, 120/120). Dashboard: 5xx panel "or vector(0)".
- Live (compose lgtm + API from the verified jar + e2e 6/6): Tempo roots in 4 min = 68, all HTTP requests plus 1 expired-hold relay send; 0 orphan query/security/redis roots (was 200+/h). 4 booking traces reach the Kafka consumer. Prometheus counters match the e2e flows; no ALERTS. Dashboard screenshot: all 5 sections populated (sent to user; scratchpad grafana-nuzul-api.png, not committed).
- Infra: validate.sh green (prod 17/17, platform+argocd 25/25, promtool 4 rules + tests); alloy validate v1.22.0 pass; four upstream charts rendered with our values.
- Security: Trivy config deploy/ 0 HIGH/CRITICAL; no secret literals in diff; Grafana login from Secret; /actuator not on Ingress; NetworkPolicy admits monitoring ns only to the API; JDBC spans without bind values.
- Notes: one e2e cold-start flake (Keycloak login timeout right after restart; passed alone). Earlier verify red run was Docker overload (own leftover Testcontainers + compose), not code.
- Status: pass

### [2026-12-14] [CI] — main run 49277882120 images job RED (transient)
- Cause: Maven Central answered HTTP 429 to the runner; jib-maven-plugin could not be resolved ("No plugin found for prefix 'jib'"). Same code passed the images job on the PR run 49275802646. Not a code defect.
- Action: gh run rerun --failed. If 429s recur: cache ~/.m2 for the images job (setup-java cache: maven) — follow-up only if it repeats.

### [2026-12-14] [ISSUE] — Prod API pod OOM-killed at startup with 512 Mi (found by 6.4 harness)
- Severity: high (prod would crash-loop). Never seen before: CI/e2e run the jar on the host without a limit.
- Measured (Jib image, 4 CPUs, -Xmx358m, 1 GiB probe): VmRSS 726 MiB at idle — heap committed 346, metaspace+class 186, code cache 45, threads/GC/native ~150; heap used ~233. 512 Mi container: OOMKilled=true ~45 s into startup (Hibernate init).
- Fix (user pick A): limit 1Gi, request 768Mi, MaxRAMPercentage=50. Validated under the 6.4 load runs.

### [2026-12-15] [BLOCKER] — 6.4 reserve latency: the pre-check (A) did not move the spike p95; root cause is elsewhere
- Reviews of A: spec PASS (after 3 missing tests were added), quality PASS (3 low: +1 pool checkout per hold; 409 now outranks the >MAX_TOTAL 400; no IT pins pre-check/hold agreement).
- Spike with A, virtual threads on (as shipped): reserve p95 25.9 s (cold) / 31.8 s / 6.4 s; one run had 2× 401 (JWKS refresh timed out after 15 s) and Redis read timeouts; Hikari pending peak 266, acquire max 17–24 s. Correctness 10/490/0 oversell in every run.
- Diagnostics: -Djdk.tracePinnedThreads shows carriers pinned by SMTP send (confirm mail), Kafka consumer fetch and ShedLock (synchronized around a pool checkout). JDK 21 + 4 carriers: pinned carriers stall the whole JVM.
- Virtual threads OFF (same image + A): p95 8.4 s cold / 3.4 s warm, 0 errors, acquire max 4.2 s.
- Remaining cost is queueing: 500 requests at t=0, ~4 short pool checkouts each, pool 10. System design sizes the peak at ~15 writes/s; the test strategy's spike criterion is correctness only. The p95<500 ms threshold in spike.js was ours (B1) and mixes the NFR with a 33×-peak instantaneous burst.
- Status: resolved by user pick A (see decisions 2026-12-15).

### [2026-12-15] [VERIFY] — 6.4 first full build attempt (environment)
- Tests: 388 run, 0 failures, 29 errors — all Testcontainers start-up (Kafka container failed, Postgres pool total=0) while the k6 load stack was still running on the same Docker.
- Security: diff reviewed (compose-local creds only, results git-ignored); helm lint --strict + render both value sets OK; kubeconform not runnable locally (ghcr pull denied) → CI.
- Status: fail — load stack stopped, full build re-running.

### [2026-12-15 11:40] [VERIFY] — story 6.4 k6 load tests + platform threads + 1 Gi API pod
- Tests: 389 passed / 0 failed — full `mvnw verify` on a quiet Docker: 384 pass, RateLimitIT's context hit a Kafka Testcontainer start flake (exit 126); RateLimitIT re-run alone 5/5.
- Load: spike 10/490/0 oversell; reserve p95 77 ms @15/s, 308 ms @150/s; search 53 ms, hotel 32 ms; idempotency 1 id; memory 812 MiB / 1 GiB (docs/load-test-nuzul.md).
- Security: diff reviewed — only compose-local dev credentials in load/ (marked LOCAL ONLY), results git-ignored, no new endpoints; helm lint --strict + render both value sets OK; kubeconform left to CI (ghcr pull denied locally).
- Status: pass

### [2026-12-16 11:25] [VERIFY] — story 6.5 cancel.e2e.ts + payWithTestCard + docs
- Tests: e2e full suite 3 runs in a row 7/7 green each (2.9 / 2.7 / 2.6 min); web lint clean; web unit 605/605 (Vitest); e2e tsc + eslint clean.
- Security: no credentials/tokens in diff (env helpers only); no app/API changes.
- Status: pass

### [2026-12-16 11:25] [ISSUE] — "Invalid PrimeUI License" badge in the production web image
- Found in the release video frames. PrimeNG 22.1.5 (since skeleton 3c317ca) ships @primeui/license-manager: no license key → console warning + fixed red badge on every page. Pre-existing, also on prod.
- Downgrade not possible (PrimeNG ≤21 needs Angular 21; also "SEE LICENSE"). Hiding the badge = removing license mechanisms, forbidden by PrimeUI terms → not an option.
- Status: open, blocks the release recording (user decision).

### [2026-12-17 13:30] [VERIFY] — story 5.1 admin hotels and room types (web)
- Tests: web unit 735 passed / 0 failed; e2e 9 passed / 0 failed (incl. new admin.e2e.ts ×2, rebuilt image); lint + tsc (app, e2e) clean
- Security: pass — npm audit --omit=dev 0 vulns; no innerHTML/bypassSecurityTrust in admin UI; tokens in memory only; HOTEL_ADMIN roleGuard on all /admin routes; server ownership (404 for other admins) unchanged, covered by HotelAdminIT
- Status: pass

### [2026-12-18 16:20] [VERIFY] — story 5.2 availability grid with bulk edit
- Tests: api full `mvnw verify` 617 unit + 401 IT, 0 failures; 7 errors all IdempotentConsumerIT context start (Kafka Testcontainer "Could not start container", known flake, untouched area) → re-run alone 7/7 pass. web unit 807/807; e2e calendar 3× green + full suite 10/10 (rebuilt images); lint + tsc (app, spec, e2e) clean.
- Coverage: api lines 98.39% / branches 93.21% (JaCoCo unit + IT); web lines 99.77% / branches 97.12%.
- Security: pass — npm audit --omit=dev 0 vulns; new GET is HOTEL_ADMIN + owner-scoped (404 other admin, IT-covered), ownership checked before any read; SQL bound params only; no innerHTML/bypassSecurityTrust/token storage in new web code; no new env vars or secrets.
- Status: pass

### [2026-12-20] [BLOCKER] — 5.3 B1: MinIO images no longer public
- minio/minio, minio/mc (Docker Hub) and quay.io/minio/* refuse pulls (denied/auth required); MinIO stopped publishing community images in late 2025. Same image backs Testcontainers MinIOContainer.
- Pullable: cgr.dev/chainguard/minio + minio-client (free tier: :latest only, pin by digest), localstack, rustfs, seaweedfs.
- Raised to user with options A/B/C.

### [2026-12-21 15:40] [VERIFY] — story 5.3 full API verify (local)
- Tests: 421 run / 0 failures / 67 errors (all environment: Docker 502 on Testcontainers start, Elasticsearch container connection refused mid-run; classes Search*, HotelSearch*, ReindexIT, ConfirmIT, ActiveHoldCapIT — none touch photos). Earlier run: 14 errors, same Docker 502 cause. A third run was killed for low system memory.
- Web: 881/881 pass, 99.76% lines; terraform test 14/14; Checkov 0 failed; helm lint OK; npm audit 0 vulns.
- Security: pass (diff grep clean, npm audit 0)
- Status: fail — local Docker cannot hold the Testcontainers suite under current memory; e2e not run
### [2026-12-20 21:50] [VERIFY] — Hdra shared infra (Redis NetworkPolicy, README, CI Trivy helm version)
- Tests: kubeconform -strict redis.yaml 4/4 valid; ci.yml parses; Trivy config with --helm-kube-version 1.31.0: chart now scanned (6 templates), 0 HIGH/CRITICAL. No app code changed.
- Security: pass — the new peer is namespace AND pod-label scoped (not namespace-wide); Redis stays passwordless (accepted, recorded in Hdra security doc).
- Status: pass

### [2026-12-22 14:24] [VERIFY] — Hdra observability (Alloy tails namespace hdra)
- Tests: alloy validate OK (v1.22.0), helm lint + kubeconform 0 invalid (14 + 17 + 25), promtool check + test rules OK
- Security: pass (one more namespace read for logs; the Alloy chart's cluster role already covers it; no new port or secret)
- Status: pass

### [2026-12-22 16:00] [VERIFY] — story 5.3 hotel photos
- Tests: api `mvnw clean verify` 671 unit + 421 IT, 0 failures / 0 errors; web unit 881/881; e2e full suite 11/11 (incl. photos.e2e.ts, first run); web lint clean. Terraform test 14/14, Checkov 0 failed, helm lint OK (2026-12-21, unchanged since). tflint runs in CI only.
- Coverage: api lines 98.52% / branches 93.27% (JaCoCo unit + IT); web lines 99.76% / branches 96.86%.
- Security: pass — npm audit --omit=dev 0 vulns; no secret patterns, innerHTML or bypassSecurityTrust in the diff.
- Note: e2e web image was built from the committed tree (git archive), not the working folder. The 2026-12-21 errors were Docker memory; none recurred.
- Status: pass

### [2026-12-22 17:20] [VERIFY] — Tomcat 11.0.29 for CVE-2026-118028 (PR #39)
- CI on PR #39: api, web, deploy, terraform (incl. tflint) green; images job red: Trivy CRITICAL CVE-2026-118028 in tomcat-embed-core 11.0.27 (managed by Spring Boot 4.1.2). RewriteValve is not used in our code.
- Fix: tomcat.version=11.0.29 in api/pom.xml; remove once Boot manages 11.0.29 or later.
- Tests: api `mvnw clean verify` 671 unit + 421 IT, 0 failures / 0 errors; packaged jar contains 11.0.29. e2e not rerun after this bump (CI runs it on main).
- Security: the image scan runs in CI on push.
- Status: pass

### [2026-12-23 09:26] [VERIFY] — Spring Boot 4.1.3 for CVE-2026-59414 (PR #39)
- CI on 86ad374: attempt 1 failed on a SonarCloud 502 after a green build; attempt 2 api green, images red: Trivy CRITICAL CVE-2026-59414 in spring-boot-security 4.1.2 (EndpointRequest/PathRequest trailing slash). Neither matcher is used in api/src/main.
- Fix: spring-boot-starter-parent 4.1.3 in api/pom.xml. tomcat.version=11.0.29 stays: Boot 4.1.3 still manages 11.0.27.
- Tests: api 671 unit + 421 IT, 0 failures / 0 errors (run separately, JaCoCo data merged). e2e not rerun locally; CI runs it on main.
- Security: pass — local Trivy scan of the amd64 Jib image, CRITICAL + ignore-unfixed, vulnerabilities only: 0 findings.
- Status: pass

### [2026-12-23 09:55] [VERIFY] — PR #40 updated from main (Spring Boot 4.1.3, Tomcat 11.0.29)
- Tests: the diff against main is monitoring.yaml, deploy/README.md and logs only; api and web are main's (green on PR #39). validate.sh exit 0 (kubeconform 14 + 17 + 25 valid, promtool OK); alloy validate OK (v1.22.0).
- Security: pass (no new code; both CVE fixes come from main, the image scan runs in CI)
- Status: pass

### [2026-12-23 11:34] [VERIFY] — story 6.6 step 2, PrimeUI license setting
- Tests: web unit 889/889, e2e 11/11 locally with the key, test-config.sh passes (Alpine + Windows), lint and build clean.
- Browser, same image: with the key no badge and no license warning on / and /search; without it the badge and warning show and the app works. No other console errors either way.
- Security: pass — npm audit --omit=dev 0 vulns; the key is only in the git-ignored .env, not in the diff or the container logs; quotes, backslashes, spaces and newlines in it stop the container.
- Status: pass

### [2026-12-23 21:11] [VERIFY] — v1.0.0 release commit e86e8ef
- Tests: main CI run 51331053081 on this commit, 6/6 jobs green incl. e2e; e2e 11/11 locally while recording. No api or web changes since. No tests rerun for the tag itself.
- Security: pass — npm audit --omit=dev 0 vulns (rerun now); Trivy image scan and Checkov green in the same CI run.
- Status: pass

### [2027-01-01] [VERIFY] — feature/light-preprod
- Tests: API 671 unit + 421 integration passed, 0 failed. Web code unchanged, unit tests not rerun (CI will).
- Cluster: throwaway k3s v1.37.1 (amd64) with Mizan's real Kafka, Keycloak, PostgreSQL and NetworkPolicies. setup.sh twice, all pods ready, 60 demo hotels, restart of API and database without loss. Only the API reaches the shared services; it cannot reach Mizan's database.
- Browser: smoke, book, cancel, sold-out, admin, calendar passed, email checks stubbed. book failed once on the cold first run (city list closed), then passed 5 of 5. Not run: photos (no bucket), expired (needs a 1-minute hold).
- Found and fixed: the shared guest could change its own password through kc_action; the realm now disables every required action.
- Security: pass. 3 images with 0 fixable HIGH/CRITICAL (amd64), Trivy config clean, shellcheck clean.
- Not checked: arm64, a real Let's Encrypt certificate, Argo CD sync, alert rule tests (unchanged, CI runs them).
- Status: pass

### [2027-01-01] [VERIFY] — chore/preprod-images
- Tests: main CI green on bce8f1c, e2e included; validate.sh all manifests valid (alert rule tests not run locally, CI runs them).
- Security: pass. The three arm64 images have 0 fixable HIGH/CRITICAL.
- Status: pass

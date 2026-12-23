# Communications Log
<!-- Tracks key questions, user preferences, handoffs -->
<!-- Format: ### [YYYY-MM-DD HH:MM] PREFERENCE/HANDOFF/QUESTION — Title -->


### [2026-11-17] [UNDERSTAND] — Sprint 0
- Owner: "lets cook" → continue with Sprint 0 per docs/stories-nuzul.md.
- Track: 🔴 Full (new project, first code, CI + infra).
- Env vars: already in .env.example (local compose defaults); prod values deferred to Sprint 6. Only new need: SONAR_TOKEN (GitHub secret) at 0.3.
- Toolchain: JDK 25 local (compile with --release 21), Node 22, Docker 27 + compose v2, gh CLI.

### [2026-11-18] [UNDERSTAND] — Story 1.1 Flyway V1 schema + InventoryIntegrityIT
- Scope: V1 migration from docs/database-nuzul.md §2 + integrity IT asserting §4 refusals (oversell, negative reserved, check_out<=check_in, dup idempotency key, unknown status).
- Track: Standard — data migration (never Quick); design already fixed in docs, so no doc chain.
- Env vars: none new (DB_URL/DB_USER/DB_PASSWORD already in .env.example).
- Lead: DBA. Open decision: how to create room_inventory monthly partitions.

### [2026-11-19 09:10] [UNDERSTAND] — Story 1.2 hotel + room-type CRUD
- Track: Standard (touches auth/authorization; backend + security + tester).
- Scope: /admin/hotels and /admin/hotels/{id}/room-types for role HOTEL_ADMIN, owner scope in SQL (owner_sub = jwt.sub), 404 not 403 on foreign hotel (security doc), cross-hotel test.
- Gaps found: no realm-role → authority mapping yet; no ProblemDetails handler yet; no catalog code yet.
- Env vars: none new.

### [2026-11-19 12:40] [UNDERSTAND] — Story 1.3 bulk inventory + rates
- Track: Standard (authz + inventory integrity; backend + DBA + security + tester).
- Scope: PUT /api/v1/admin/room-types/{id}/inventory [{night,total}] (refuse total < reserved) and PUT .../rates [{night,priceMad,refundable}]; HOTEL_ADMIN, owner-scoped; nights limited to [today, today+180) to keep the pg_partman DEFAULT partition empty (database doc §2.1).
- Module question: inventory owns room_inventory/rate but ownership lives in catalog (closed Modulith module).
- Env vars: new APP_TIME_ZONE (default Africa/Casablanca) for "today"; no secrets.

### [2026-11-19 15:35] [UNDERSTAND] — Story 1.4 reserve() guard + release gates 1–2
- Track: Full-depth Standard (core double-booking guard; release gates LastRoomConcurrencyIT, MultiNightAtomicityIT; DBA + backend + test architect).
- Binding: system-design §"double-booking guard" (one atomic conditional UPDATE, rowcount == nights else 409 SOLD_OUT, ascending night order), database doc §3 (half-open, CHECK backstop).
- Conflict found: the doc's plain range UPDATE does not guarantee ascending lock order (1.3 quality review) → needs ordered FOR NO KEY UPDATE CTE in the same statement; doc to be updated.
- No HTTP endpoint (reservation module is 2.1): guard exposed as inventory module API, tested at that level. No new env vars.

### [2026-11-20] [UNDERSTAND] — Story 1.5 seed data
- Track: Standard (writes inventory/catalog data; must respect booking window + ascending lock rules).
- Scope: 6 cities (Marrakech, Fès, Chefchaouen, Essaouira, Agadir, Tanger), ~60 hotels, room types, 180 days inventory + rates.
- Gaps: Keycloak admin user has no pinned id → seeded owner_sub can't match its JWT sub; story 1.4 not on main (stacked-PR merge order).
- Env vars: one new flag for enabling the seed (default off).

### [2026-11-20] [UNDERSTAND] — Story 2.1 Hold (POST /reservations + Idempotency-Key)
- Track: Standard (new module behaviour, concurrency gate, Redis introduced). Specialists: backend-dev lead, DBA (lock/insert order), test-architect (gates 1+3), security (guest from JWT).
- Scope: POST /api/v1/reservations → 201 {id, status HELD, holdExpiresAt, totalMad} · 409 SOLD_OUT; Idempotency-Key UUID header required; Redis + UNIQUE(guest_sub, idempotency_key); IdempotencyIT (5x parallel → 1 reservation, 5 identical; works with Redis stopped).
- Carried: 40P01 retry around outer hold tx; refuse nights without rate; retarget gate 1 (LastRoomConcurrencyIT) to exactly 1 HELD via the hold path; validate before tx.
- Found: gate 3 ("5 identical responses" in parallel) conflicts with design step 1 ("409 IN_PROGRESS" when PENDING) → needs a decision.
- Env vars: REDIS_URL already in .env.example; APP_HOLD_MINUTES exists. No new values needed.
- Out (later stories): outbox row (3.1), rate limits / active-hold cap (2.5), confirm (2.2).

### [2026-11-21] [UNDERSTAND] — Story 2.2 Confirm via PaymentPort
- Track: Standard (payments → never Quick; touches reservation + new payment module + a migration). Specialists: backend-dev lead, DBA (V2 migration, status guard), security (IDOR on /reservations/{id}), test-architect.
- Scope: POST /api/v1/reservations/{id}/confirm {paymentToken} → 200 CONFIRMED · 410 HOLD_EXPIRED · 402 PAYMENT_FAILED; PaymentPort + FakePaymentAdapter (token ending 0002 fails); payment row; confirm retryable.
- Key risk: confirm racing expiry (2.4) and double-click double charge; design rule "no external call inside a transaction".
- Env vars: none new (fake adapter). Out: outbox ReservationConfirmed (3.1), email (3.4), reconciliation job (later).

### [2026-11-21] [UNDERSTAND] — Story 2.3 Cancel with free-cancellation rule
- Track: Standard (payments/refunds + inventory release + likely migration → never Quick). Specialists: backend-dev lead, DBA (release lock order, V3?), security (IDOR), test-architect (cancellation policy unit tests per test strategy).
- Scope: POST /api/v1/reservations/{id}/cancel → 200 CANCELLED with refund flag from the rate; inventory released in the same tx as the status change (ordered FOR NO KEY UPDATE, all columns from locked values — carried from 2.1/2.4).
- Gaps: reservation has no frozen cancellation policy (rate rows are admin-editable after booking); Payments.refund only handles PENDING (needs CAPTURED → REFUNDING); "cancel a HELD hold" not specified.
- Env vars: none new. Out: cancellation email (3.4), outbox (3.1).

### [2026-11-21] [UNDERSTAND] — Story 2.4 Hold expiry job + HoldExpiryIT (gate 4)
- Track: Standard (data release + concurrency gate + new dependency/migration). Specialists: backend-dev lead, DBA (SKIP LOCKED, lock order, ShedLock table), test-architect (gate 4), devops (multi-pod scheduling).
- Scope: every 30 s, HELD past hold_expires_at → EXPIRED + release inventory in the same tx, exactly once even with two schedulers racing; never clear hold_expires_at.
- Constraint from 2.3 review: one reservation per transaction (batch row locks can deadlock with cancel/hold across room types). Design doc says "batches of 500" → keep 500 as the per-run cap, not the tx size.
- Env vars: none required (cron/interval as app property with default).

### [2026-11-23] [UNDERSTAND] — Story 2.5 rate limiting + IDOR tests
- Track: Standard (security control on the booking API; touches reservation flow + Redis + SQL).
- Scope (security-nuzul.md §2/§6): max 5 active holds per guest; 30 req/min per guest on POST; rate-limit test; IDOR test per resource.
- Found: IDOR already covered per resource (HotelAdminIT, RoomTypeAdminIT, InventoryBulkIT, RateBulkIT, ConfirmIT, CancelIT); no GET reservation endpoint yet.
- Env vars: none new (Redis already configured); limits become properties with defaults.
- Branch: feature/2.5-rate-limits off main (PR #11 merged).

### [2026-11-30] [UNDERSTAND] — Story 3.4 Notifier
- Scope: replace the placeholder `ReservationEventsListener` log line (consumer "notification", name must not change) with real confirmation/cancellation emails (Thymeleaf) over SMTP (Mailpit in dev).
- Facts: ReservationEvent carries no PII (by design), so the notifier must look up guest name/email (reservation table) and hotel name (catalog HotelSnapshots) in-process. No spring-boot-starter-mail/thymeleaf in pom yet. Env vars SMTP_HOST/PORT/USER/PASSWORD + MAIL_FROM already in .env.example (local values = Mailpit); prod values due Sprint 6.
- Track: Standard (two modules' public APIs + new infra dependency; not auth/payments/migration).

### [2026-12-01 00:15] [UNDERSTAND] — Story 4.1 Angular shell, tokens, PrimeNG preset, i18n FR/EN, OIDC login
- Track: 🟡 Standard (touches auth → never Quick; ~1 day, one deployable). Lead: Frontend Dev; Security Engineer at verify.
- Exists: Angular 22 + PrimeNG 22 + Aura with terracotta primary only, empty routes, "Sign in" stub; Keycloak client nuzul-web (public, PKCE S256, redirect localhost:4200/*, audience mapper nuzul-api).
- Fixed by docs: angular-auth-oidc-client (ADR-5), signals with no NgRx (ADR-6), tokens in memory (security §3), ui-nuzul tokens (light/dark, Inter + Fraunces).
- SPA env vars: OIDC issuer, client id, API base URL (dev values known; prod in Sprint 6).

### [2026-12-01 11:45] [UNDERSTAND] — Story 4.2 search + results + filters
- Track: 🟡 Standard (UI + API contract; possibly a small API addition). Lead: Frontend Dev; Backend Dev if a cities endpoint is added.
- API as built: GET /api/v1/search?city&checkIn&checkOut&guests&rooms&minPrice&maxPrice&stars[]&amenities[]&page&size → {items[hotelId,name,city,stars,amenities,roomTypeId,stayTotalMad,nightlyFromMad], page, size, hasMore, degraded}. City is an exact ES term match. Ordered cheapest first (degraded: by name); no sort param, no photos (Sprint 5), no cities/amenities endpoints.
- Seed: 6 cities (Marrakech, Fès, Chefchaouen, Essaouira, Agadir, Tanger), 10 amenities keys. UX: home search → results with filters on the left; dates shown as nights; total for the stay; skeletons; errors say what to do next.
- No new env vars.

### [2026-12-06] [UNDERSTAND] — Story 4.4 hold + countdown + confirm
- Owner: "merged continue". Track: Standard (touches auth + payment flow, web + likely one API read). No new env vars (fake payment adapter, existing Keycloak/WEB_* config).
- Existing API: POST /reservations (Idempotency-Key, 201 HELD {id,status,holdExpiresAt,totalMad}, 409 SOLD_OUT, 429), POST /{id}/confirm {paymentToken} (200/402/410/409), cancel. No GET of one reservation yet. Fake adapter declines tokens ending 0002.

### [2026-12-07 16:10] [UNDERSTAND] — 4.5 My reservations + cancel
- PR #20 merged by user; "continue" → story 4.5. Track: Standard (API + web, touches the refund path of cancel → never Quick).
- Scope: new GET /me/reservations (designed as paginated, not built), web "My reservations" list, cancel from /reservations/:id with free/non-refundable shown before the click (ux §Manage). Cancel API exists (2.3). No new env vars.

### [2026-12-08] [UNDERSTAND] — Story 4.6 Playwright: book, sold out, expired
- Track: Standard (new test tooling across web, API config and CI; more than one approach).
- Scope per docs: test-strategy E2E row (search → hold → confirm → Mailpit email; sold out; hold expired) against a prod build + compose stack; devops doc: E2E job on main only, upload trace + video.
- Known: realm users guest@nuzul.local (GUEST) and admin@nuzul.local (GUEST + HOTEL_ADMIN); hold length APP_HOLD_MINUTES (minutes); tokens in memory (each test signs in through Keycloak).
- Env vars: E2E_BASE_URL, E2E_API_URL, E2E_MAILPIT_URL, E2E_GUEST_USER/PASSWORD, E2E_ADMIN_USER/PASSWORD (local demo values from the realm import) → .env.example.

### [2026-12-09] [UNDERSTAND] — search minPrice after paging (bug fix)
- Track: Standard (search API + ES index + web results page). Branch fix/search-min-price-paging. No new env vars.
- Cause: ES sorts candidates by the check-in month's CHEAPEST rate and cannot pre-filter minPrice (a hotel whose cheapest room is under min may have a pricier room in range); SearchService drops out-of-range room types after paging. With minPrice set, the first candidate pages are cheap hotels that are all dropped → items [] with hasMore true; the web shows "Aucun hôtel" and no load more when items is empty, so later matching hotels are unreachable.

### [2026-12-10 11:00] [UNDERSTAND] — "Invalid PrimeUI License" badge
- PrimeNG 22 (also 20/21) is under the PrimeUI license: commercial with a free Community License (individuals/portfolio qualify); no key → console warning + red badge. Terms forbid removing the license mechanism; older versions are no option (same license, no Angular 22). Track: Standard (web runtime config, container entrypoint, CI script test, env, docs).
- Env: new optional PRIMEUI_LICENSE (web container) — value from the user, never committed.

### [2026-12-11] [UNDERSTAND] — dev npm advisories (web)
- npm audit: 9 (1 critical cross-spawn Windows-only, 8 moderate css-what/minimatch via typescript-eslint 8.72.1); --omit=dev 0. Track: Standard (dependencies). PrimeUI badge skipped by user.

### [2026-12-11] [UNDERSTAND] — tzdata risk re-assessed
- Morocco permanent GMT from 2026-09-20 (IANA tzdata 2026c). CI/runtime JDK 21 (newer tzdata) is correct; local JDK 25.0.3 (tzdata 2026a) is stale. Tests use fixed offsets. Track: Standard (API runtime + docs).

### [2026-12-11] [UNDERSTAND] — stale "E2E Riad" hotels in the local DB
- ~15 active E2E hotels from runs before retireHotel; local data only (CI DB is fresh). Track: Standard (data change).

### [2026-12-12] [UNDERSTAND] — Story 6.5 (v1.0 video + tag v1.0.0)
- Track: Standard (release request; never Quick). Lead: tester (recording), deployment (tag).
- Story 6.5 = Playwright video (CTS rule 9) + tag v1.0.0. Playwright already records per test (video: 'on'); 6 e2e tests (smoke ×3, book, expired, sold-out); ffmpeg available to join clips; no tags yet; .recordings/ not gitignored.
- Finding: Sprint 6 stories 6.1 (Helm + Argo CD), 6.2 (Terraform S3/CloudFront/IAM), 6.3 (OTel/Prometheus/Grafana/Loki), 6.4 (k6 spike report) are NOT built (no deploy/helm, no *.tf, no k6 report), and no decision defers them. Tagging v1.0.0 now would mark an incomplete Sprint 6 → raised to user in BRAINSTORM.
- Env vars: none new.

### [2026-12-12] [UNDERSTAND] — Story 6.2 Terraform (open, paused by user)
- Track: Standard (cloud infra). Questions put to user, unanswered: (1) scope — 🟢 A backup bucket + IAM + remote state + CNPG backup wiring (recommended) / 🟡 B build story 5.3 photos first, then full 6.2 / 🔴 C full 6.2 without 5.3 (not recommended); (2) apply to a real AWS account (needs account, region e.g. eu-west-3, auth: CLI profile or GitHub OIDC) or CI-validation only like 6.1.

### [2026-12-13] [UNDERSTAND] — Story 6.2 answers (session resumed, "lets cook")
- Scope: 🟢 A — S3 backup bucket + IAM + remote state + CNPG backup wiring. Photo bucket/CloudFront deferred to story 5.3.
- Apply: CI validation only (no AWS account, no credentials, no cost) — same posture as 6.1.
- Local: Terraform 1.11.4 installed; tflint/checkov not installed (CI only). Env vars: none new for the app; CNPG reads AWS keys from a k8s Secret (documented, never committed).

HANDOFF: Orchestrator → DevOps/DevSecOps
Context: 6.2 scoped to backup bucket + IAM + remote state + CNPG Barman wiring, validate-only in CI.
Need: BRAINSTORM implementation options.
Constraints: devops doc path infra/terraform/aws; CI step fmt -check + validate; YAGNI; no real apply.

### [2026-12-13] [UNDERSTAND] — Story 6.3 OTel, Prometheus, Grafana, Loki
- PR #30 merged by user ("merged"); main CI watched. Track: Standard (API runtime deps + k8s platform + chart; more than one approach).
- Story: OTel agent, Prometheus metrics, Grafana dashboard JSON, Loki. Design (system-design §Observability): metrics reservations_held/confirmed/sold_out/holds_expired, idempotency replays, search latency, notifications; traces HTTP → SQL → Kafka → consumer; JSON logs with traceId to Loki; alerts oversell=0, outbox lag > 60 s, notifications.failed > 0, error rate > 1 %. Devops budget: kube-prometheus-stack (slim) + Loki + Tempo ≈ 1.2 GB.
- As built: actuator exposes health,info,modulith only; no Prometheus registry, no tracing, plain-text logs. Existing meters: search latency timer, search breaker, outbox lag/failed gauges, rate-limit rejected, notifications sent/failed. Missing: the reservation business counters. Chart NetworkPolicy has a note reserving the Prometheus namespace for 6.3.
- Spring Boot 4.1.2.

### [2026-12-13] [UNDERSTAND] — Story 6.3 OTel, Prometheus, Grafana, Loki
- PR #30 merged by user ("merged"); main CI watched. Track: Standard (API runtime deps + k8s platform + chart; more than one approach).
- Story: OTel agent, Prometheus metrics, Grafana dashboard JSON, Loki. Design (system-design §Observability): metrics reservations_held/confirmed/sold_out/holds_expired, idempotency replays, search latency, notifications; traces HTTP → SQL → Kafka → consumer; JSON logs with traceId to Loki; alerts oversell=0, outbox lag > 60 s, notifications.failed > 0, error rate > 1 %. Devops budget: kube-prometheus-stack (slim) + Loki + Tempo ≈ 1.2 GB.
- As built: actuator exposes health,info,modulith only; no Prometheus registry, no tracing, plain-text logs. Existing meters: search latency, search breaker, outbox lag/failed, rate-limit rejected, notifications sent/failed. Missing: reservation business counters. Chart NetworkPolicy reserves the Prometheus namespace for 6.3.
- Spring Boot 4.1.2. Branch feature/6.3-observability from main (e5ef773).

### [2026-12-14] [UNDERSTAND] — Story 6.4 k6 spike test (🟡 Standard track)
- User: "yes, start 6.4" (after PR #31 merged). Recommended order agreed: 6.4 → Sprint 5 → 6.5.
- Spec: test strategy "500 VUs on one room type with 10 rooms, exactly 10 confirmed, rest 409"; NFR p95 search < 300 ms, hotel page < 250 ms, reserve < 500 ms; devops doc: re-measure API memory under k6 load. Report in docs/.
- Constraints found: per-guest rate limits (30 POST/min, 5 active holds) → distinct guests needed; local realm has no direct-grant client. Env vars: none new for prod; k6 run vars (base URL, Keycloak admin) local only.

### [2026-12-16 09:50] [UNDERSTAND] — story 6.5 release video + v1.0.0
- Track: Standard (release/ship work; tester + devops + deployment touched).
- Found: Playwright already records `video: 'on'` (5 tests: book, sold-out, expired, 2 smoke + Mailpit). Gap vs critical flows: cancel (only Vitest/manual). No admin UI (out of scope). `.recordings/` absent, not git-ignored. No tags yet.
- Env vars: none new.
- Branch: feature/6.5-release-video off main 5078eab. main CI for the merge in progress.

### [2026-12-17] [UNDERSTAND] — story 5.1 admin hotels and room types
- Track: Standard (frontend feature behind HOTEL_ADMIN role guard; touches auth routing).
- Found: admin API already built in Sprint 2 (GET/POST/PUT /admin/hotels, GET/POST/PUT /admin/hotels/{id}/room-types; no DELETE, retire via status=INACTIVE). Types already in web schema.d.ts. Keycloak seeds admin@nuzul.local with HOTEL_ADMIN.
- So 5.1 = Angular admin UI (UX journey 1: My hotels → hotel → Room types). No new env vars.

### [2026-12-18] [UNDERSTAND] — story 5.2 availability grid with bulk edit
- Scope (ux §Hotel-admin 2): per room type, 90 nights × (total, reserved, price); bulk edit a date range (set total / price); refuse total < reserved inline with the count.
- Exists: PUT /admin/room-types/{id}/inventory and /rates (all-or-nothing, 409 INVENTORY_BELOW_RESERVED with nights, window 180 days, batch ≤ 180). Missing: any read of total/reserved/price for admins → new GET needed.
- Track: 🟡 Standard (API read endpoint + web page, Backend + Frontend). No new env vars. No schema change expected.
- Branch: stacked on feature/5.1-admin-hotels (PR #35 unmerged; grid links from the room types page).

### [2026-12-20] [UNDERSTAND] — story 5.3 S3 presigned photos
- Track: Standard (migration + owner-auth endpoint + infra; Backend, DBA, Security, DevOps, Frontend).
- Binding: presign endpoint, private bucket, 5-min PUT, jpeg/png/webp ≤5 MB, CloudFront OAC, app never proxies bytes.
- Found: MinIO missing from compose.yaml (story 0.2 gap); no photo table (next V9); S3 env vars exist; no photos bucket in Terraform.
- New env vars proposed: APP_PHOTO_PRESIGN_TTL, APP_PHOTO_MAX_BYTES, MinIO root creds (local demo).
- Open scope Qs to user: Terraform in 5.3? guest display? upload+delete only? search thumbnail (rec. skip).

### [2026-12-21 10:20] HANDOFF — Orchestrator → DevOps/DevSecOps (5.3 Batch 4)
- Context: Batches 1–3 committed (MinIO compose, backend presign/confirm, web page + CSP).
- Need: photos.tf (bucket, CloudFront OAC hotels/* only + nosniff, CORS, IAM), tftest, Helm API env, docs.
- Constraints: existing aws root style; S3_ENDPOINT empty in prod; reference cloud-security.md loaded.
### [2026-12-20 21:40] [UNDERSTAND] — Hdra shared infra (from Hdra story 6.1)
- Hdra's chart (approved in Hdra's 6.1 plan) uses Nuzul's Redis (DB 1), Kafka and Keycloak. Track: Standard (cross-repo infra). Only Redis's NetworkPolicy blocks it.

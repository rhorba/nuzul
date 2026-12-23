# Corrections & Plan Changes
<!-- Tracks scope changes, pivots, plan adjustments -->
<!-- Format: ### [YYYY-MM-DD HH:MM] SCOPE_CHANGE/PIVOT/REPLAN — Title -->


### [2026-11-17] [EXECUTE] — Sprint 0.2 plan changes
- MinIO dropped from compose: community images no longer published (Docker Hub/Quay). S3 stand-in chosen at Sprint 5 (SeaweedFS or RustFS); prod uses AWS S3, so no RAM-budget impact.
- Postgres host port 5435 (5432–5434 taken by owner's other projects). .env.example + api default updated.

### [2026-11-19 10:40] [PLAN CHANGE] — 1.2 Batch 3 scope widened
- Owner chose to fold all 8 Batch 2 quality findings (3 medium, 5 low) into Batch 3 alongside room types.

### [2026-11-19 13:40] [PLAN CHANGE] — 1.3 Batch 2 also fixes admin authz ordering
- Adds URL-level `/api/v1/admin/**` hasRole(HOTEL_ADMIN) (keeps @PreAuthorize) + GUEST-invalid-body→403 regression tests on all admin controllers, comment reword on lock order, CodedException.properties null-safe. Reason: quality-review Medium #1 is a real authz-ordering defect in shipped 1.2 code.
- Medium #2 (reserve lock order) carried to story 1.4.

### [2026-11-19 16:55] [CORRECTION] — 1.4 guard predicate must use locked values
- Design doc claim "re-checked on the latest row version under the lock" was false for rows filtered out on the old snapshot. Fix: predicate on CTE columns (l.reserved/l.total) + night range on r; doc and comment corrected; regression IT for concurrent release. Sent back to implementer with all lows.

### [2026-11-19 17:40] [CORRECTION] — 1.4 guard: reviewer's fix also wrong; adopt SET from locked values
- Reviewer's SQL (guard on l, SET r.reserved + n) turned the false SOLD_OUT into a 23514 CHECK violation on a released room: the new value is built from the stale snapshot tuple of r. Reproduced by implementer in ReserveLockWaitIT and on raw PG16.
- Decision (orchestrator, within approved Balanced approach): `SET reserved = l.reserved + :rooms` + guard on l + night range on r. r only locates the row via immutable columns; l holds the locked latest values; lock held CTE→UPDATE so the value is exact. Doc/comment to state this, drop the EvalPlanQual claim.

### [2026-11-20] [CORRECTION] — Story 1.5 named interfaces
- Plan said type-level @NamedInterface on domain types; that breaks domainHasNoFrameworkDependencies. Switched domain to package-level (package-info) and excluded package-info from that ArchUnit rule only.

### [2026-11-20] [CORRECTION] — Story 2.1 duplicate-key handling
- Plan said catch 23505 then replay outside the tx. Switched to INSERT … ON CONFLICT ON CONSTRAINT reservation_idem DO NOTHING: same wait-on-unique-index behaviour, no aborted transaction, replay read inside the same tx. Spring 7 RetryTemplate (programmatic) instead of @Retryable to make retry-outside-transaction ordering explicit.

### [2026-11-21] [CORRECTION] — Story 2.2 charge/refund idempotent by state
- Plan: charge only PENDING payments. Twin confirms sharing a payment could reach charge after the other captured → 500. Now charge answers from state (CAPTURED/REFUNDED → stored approval, FAILED → declined) and refund on REFUNDED is a no-op; provider_ref keeps the charge ref.

### [2026-11-21] [CORRECTION] — Story 2.2 review HIGH: refund vs capture race
- Found by quality-reviewer: refund read PENDING → provider refund → conditional update; a twin confirm could capture in the gap → CONFIRMED + refunded money. Fix: refund claims PENDING→REFUNDED before the provider call; capture returns boolean and tx2 rolls back (CaptureLost) when the claim won; confirm's `now` read inside tx2; charge answers from state when its guarded update loses; cancelled-during-charge → 409. Tests added (unit) + ConfirmIT asserts a single provider idempotency key.

### [2026-11-21] [CORRECTION] — Story 2.3 review (FAIL → fixed)
- HIGH: concurrent cancels (or a cancel overlapping confirm's refund) could both call provider.refund for one claimed refund. Exactly-once from our side is impossible outside a tx; fixed the standard way: PaymentPort.refund takes a required idempotency key ("refund-" + payment id), written into its contract; fake + stand-ins dedupe; CancelIT asserts distinct refund keys.
- MEDIUM: free cancel with no captured payment now logs ERROR. Added CancelIT cancel-during-charge race (cancel wins → confirm 409 → REFUNDED). DST unit test (America/Santiago midnight gap).
- LOW: V3 backfill sets free_cancel_until only for refundable rows; zone hard-code documented. Carry to 2.4: expiry must process one reservation per tx (reservation row → its inventory), never batch-lock several reservation rows.

### [2026-11-25] [CORRECTION] — 3.2 B3 reindex must not lose live writes
- Quality review of B1 (M3): listener writes during a reindex go to the old index and are dropped at the swap. B3 plan change: while the reindex holds its advisory lock, the listener also writes to the in-progress index (or reindex re-applies changes after swap). Replaces the "accepted limit" in the 3.2 plan.

### [2026-11-26] [CORRECTION] — 3.2 B3 resolves the 2026-11-25 live-write correction via catch-up (not dual-write); B3 also carries its ITs (implementer is test-first), B4 = docs + VERIFY + ship

### [2026-11-28] [EXECUTE] — Rest5 per-request responseTimeout ignored (3.3 B2)
- Plan said per-request RequestConfig; it does not work on the async client. Switched to async client bounded wait + cancel.

### [2026-11-29 06:20] [CORRECTION] — Wrong first diagnosis of the ReserveDeadlockFreedomIT CI failure
- What changed: the fixture retry (6d3979a) treated the failure as a page free-space flake; it was really a month-boundary range across the monthly partitions. Reverted and replaced with nights pinned to one month.
- Lesson: a failure that repeats identically across retries is deterministic; check the schema (partitioning) before blaming storage luck.

### [2026-12-08] [CORRECTION] — 4.6 B1 topology: same-origin proxy instead of absolute API URL
- Planned: nginx web image on :4200 calling the API at http://localhost:8080/api.
- Found: the API has no CORS handling (app.cors-origin / APP_CORS_ORIGIN is configured but not wired in code); the cross-origin call is blocked.
- Change: e2e-only nginx proxy on :4200 (/api → host :8080, rest → web container, WEB_API_BASE_URL=/api), same origin as the prod ingress. No production code change. CORS gap raised to the user.

### [2026-12-11] [CORRECTION] — tzdata VERIFY run in three foreground chunks
- Full `mvn verify` (≈16 min) crashed Docker / was killed for low host memory (stray hdra Testcontainers, then idle-time reaping). Re-ran as 3 foreground chunks sharing target/jacoco.exec: unit + seed ITs; search/shared/notification/payment/OpenApi/Cities ITs (haltOnFailure=false); reservation/inventory/catalog ITs with the real JaCoCo gate. Same tests, same combined coverage.

### [2026-12-14] [CORRECTION] — 6.3 logs: plain pattern instead of ECS JSON
- Planned (B1): JSON (ECS) logs via LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs. Found in VERIFY: logback-spring.xml (3.4 email masking) wires only the plain appenders, so the setting never took effect; B1 had no test for it.
- User chose plain text: Alloy joins stack traces (multiline) and labels the level by regex; Grafana's trace link matches [traceId-spanId]. ECS env removed from values-prod, docs and .env.example. Masking untouched.

### [2026-12-15] [CORRECTION] — 6.4: lock-free sold-out pre-check reverted after measurement
- Planned (blocker pick A, 2026-12-14 SESSION_END): pre-check before the hold transaction would cut the spike's reserve p95.
- Measured: no gain in the spike (cause was virtual-thread pinning + burst queueing); in reserve-rate.js flash (150/s) p95 3.31 s with it vs 308 ms without (187 vs 0 dropped). Extra pool checkout per request outweighs the lock wait it skips.
- Action: per the pre-agreed rule ("revert if it doesn't earn its place"), HoldService/HoldServiceTest restored to HEAD; system design §2 lists it as rejected option (d) with the numbers.

### [2026-12-17] — story 5.1 Batch 2 review corrections
- Save-time 404 kept the brief's behaviour (general error, keep edits) instead of implementer's "not found" screen.
- Accepted extras beyond brief: focus first invalid field, live-region announcements, "(optional)" label markers, badInput "Enter a number" check.

### [2026-12-20] [CORRECTION] — 5.3 orphan cleanup
- BRAINSTORM claimed a plain bucket lifecycle clears orphan uploads; it cannot tell orphans from confirmed photos.
- Fix: presigned PUT signs x-amz-tagging pending=true; confirm deletes the tag; lifecycle expires pending=true after 1 day. Adds s3:PutObjectTagging to IAM.

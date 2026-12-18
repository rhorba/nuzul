# Risk Log
<!-- Tracks risks identified and their mitigations -->
<!-- Format: ### [YYYY-MM-DD HH:MM] SECURITY/PERFORMANCE/DEPENDENCY — Title -->


### [2026-11-18] [RISK] — pg_partman on CloudNativePG (k3s)
- Standard CNPG operand images don't ship pg_partman. Helm sprint must build a CNPG-compatible image (FROM ghcr.io/cloudnative-pg/postgresql:16.x + postgresql-16-partman) and set shared_preload_libraries=pg_partman_bgw.
- Impact: medium (deploy blocker if missed). Owner: DevOps, Helm sprint.

### [2026-11-26] [RISK] — search-indexer partition stall on persistent ES 5xx (owner-accepted trade-off)
- Signal today: consumer lag on search-indexer only. Mitigation: WARN per outage retry + lag alert (observability backlog); runbook: fix cluster or reset offsets + reindex.

### [2026-11-28] [RISK] — public GET /api/v1/search not rate-limited (story 3.3)
- Anonymous, each call = 1 ES query + 2 PG queries (bounded by size ≤ 50, ≤ 30 nights, rooms ≤ 9). Scraping or a flood loads PG, more so when the breaker is open (fallback).
- Mitigation: ingress rate limit in Sprint 6 (6.1 Helm/ingress); breaker caps ES impact. Impact: medium. Owner: DevOps, Sprint 6.

### [2026-11-30] [RISK] — SMTP without STARTTLS (story 3.4)
- spring.mail has no mail.smtp.starttls.enable/required; fine for Mailpit, but a prod relay with SMTP_USER/SMTP_PASSWORD would get credentials and guest emails in clear text.
- Mitigation: Sprint 6 (6.1 prod values) add SMTP_STARTTLS (enable + required=true in prod) or port 465 SSL. Impact: high in prod if missed. Owner: DevOps/Security, Sprint 6.

### [2026-11-30] [RISK] — FAILED guest emails need an ops path (story 3.4)
- Rows parked FAILED after 8 tries stay in email_outbox; no admin replay endpoint (YAGNI). Signal: notifications.failed gauge > 0 (alert in Sprint 6 observability). Runbook: fix cause, `UPDATE email_outbox SET status='PENDING', attempts=0, next_attempt_at=now() WHERE status='FAILED'`.

### [2026-12-01] [RISK] — SPA silent sign-in needs same-site Keycloak (story 4.1)
- The prompt=none iframe needs Keycloak's session cookie in a frame; works when SPA and Keycloak are same-site (localhost:4200/8180; nuzul.ma / auth.nuzul.ma). Cross-site + third-party-cookie blocking → users signed out on every reload.
- Mitigation: Sprint 6 hosts Keycloak on a subdomain of the SPA's site. Owner: DevOps, Sprint 6. Also: realm nuzul-web redirect URIs/web origins only list http://localhost:4200 — prod origins added in Sprint 6.

### [2026-12-02] [RISK] — 4.2 results page lows carried
- Filters: while min>max hint shows, checkbox changes are not applied. Live region inserted pre-filled on invalid→valid URL; focus to body after new stay submitted on /search. Revisit in 4.3/a11y pass.

### [2026-12-02] [RISK] — guests/rooms +/- buttons unlabeled (PrimeNG inputnumber showButtons), from 4.2 B3; fix in next web story

### [2026-12-06] 4.3 carried lows
- HotelPageCacheRedisDownIT duplicates UnreachableRedis → one extra Testcontainers context (~55 s CI).
- Hotel page spec: external-navigation focus assertion weak (passes without prior focus).
- A blackholed Redis adds ~0.6 s to every uncached hotel page (read + write timeouts); no circuit breaker (YAGNI until load test 6.4).
- Room types per hotel uncapped (owner-controlled, accepted in B1).

### [2026-12-08] [RISK] — Africa/Casablanca offset depends on the JDK's tzdata
- JDK 21 (CI, runtime image eclipse-temurin:21-jre) and JDK 25 disagree on Casablanca's offset in Dec 2026 (UTC+0 vs UTC+1). "Today" (list split, policy dates) can differ by one hour around midnight depending on the runtime's tzdata.
- Impact: low (an hour's window at midnight). Mitigation later: pin a tzdata update (tzupdater) or move the runtime to a JDK with the current rules; tests avoid tzdata by using fixed offsets.

### [2026-12-11] [RISK RESOLVED] — Africa/Casablanca offset depends on the JDK's tzdata
- Real cause: Morocco is on permanent GMT since 2026-09-20 (IANA tzdata 2026c). CI and the runtime image (floating eclipse-temurin:21-jre) are correct; the stale one was the local JDK 25.0.3 (tzdata 2026a, still UTC+1).
- Mitigation shipped: api startup logs its tzdata version and WARNs (never fails) when Casablanca is not +00:00 in Dec 2026 (TzdataCheck); docs/devops-nuzul.md "Time-zone data". Owner action: update the local JDK.

### [2026-12-17] RISK — web unit suite cold-start timeouts
- First test in some spec files (search.page, hotel.page, admin-hotel-form) occasionally exceeds Vitest's 5s default under full-suite load locally (1 of 3 runs). Could flake CI. Watch the PR's web job; if it recurs, raise testTimeout in the test config as a separate chore.

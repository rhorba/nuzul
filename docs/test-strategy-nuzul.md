# Test Strategy: Nuzul

Owner: Test Architect · Status: DRAFT

## Pyramid
| Layer | Tool | Scope |
|---|---|---|
| Unit | JUnit 5, AssertJ | Domain: price calculation, the hold state machine, the cancellation policy (pure Java, no Spring) |
| Architecture | Spring Modulith `verify()`, ArchUnit | Module boundaries; the domain does not import Spring |
| Integration | Testcontainers (Postgres, Redis, ES, Kafka) | Repositories, the guard SQL, the outbox → Kafka path, ES queries, DB integrity tests |
| API | MockMvc + Spring Security test JWTs | Controllers, `problem+json` codes, IDOR and cross-hotel tests |
| Frontend unit | Vitest (Angular) | Services, the countdown, problem mapping; auth storage/interceptor/guard, i18n key parity, token contrast |
| E2E | Playwright against a prod build + compose stack | Search → hold → confirm → email in Mailpit; sold out; hold expired (story 4.6); admin bulk edit (with the admin UI) |
| Load | k6 (`load/`, run locally by `load/run.sh`) | Spike: 500 VUs on one room type with 10 rooms, expecting exactly 10 confirmed and the rest 409 (correctness gate). Reserve p95 < 500 ms at 15/s and 150/s (`reserve-rate.js`); search and hotel-page p95 on a read ramp; idempotency storm. Report: `docs/load-test-nuzul.md` |

## Release-gate tests (named, must exist before Sprint 2 closes)
1. `LastRoomConcurrencyIT`: 200 threads, 1 room left, exactly 1 `HELD`, 199 `SOLD_OUT`, and `reserved == total` afterwards.
2. `MultiNightAtomicityIT`: night 2 of 3 is full, so the hold fails and nights 1 and 3 are unchanged.
3. `IdempotencyIT`: the same key sent 5× in parallel gives 1 reservation and 5 identical responses; it also holds with Redis stopped.
4. `HoldExpiryIT`: an expired hold releases inventory exactly once, even with two schedulers racing.
5. `InventoryIntegrityIT`: the DB refuses oversell even through a raw SQL write.

## Security tests (story 2.5, security doc §6)
**IDOR / cross-owner, one per resource.** Another owner or guest always gets 404 (never 403), and nothing changes.

| Resource | Endpoint(s) | Test |
|---|---|---|
| Hotel | `GET/PUT /api/v1/admin/hotels/{id}` | `HotelAdminIT.otherOwnerGetsNotFoundOnGetAndPutAndHotelIsUnchanged` |
| Hotel list | `GET /api/v1/admin/hotels` | `HotelAdminIT.listReturnsOnlyCallersHotelsNewestFirstWithPageMetadata` |
| Room type | `/api/v1/admin/hotels/{hotelId}/room-types/**` | `RoomTypeAdminIT.otherOwnerGetsHotelNotFoundOnEveryEndpointAndNothingChanges`, `updateUnderTheWrongHotelIsRoomTypeNotFoundAndLeavesItUnchanged` |
| Inventory | `PUT /api/v1/admin/room-types/{id}/inventory` | `InventoryBulkIT.otherOwnerIs404RoomTypeNotFoundAndNothingChanges` |
| Rates | `PUT /api/v1/admin/room-types/{id}/rates` | `RateBulkIT.otherOwnerIs404RoomTypeNotFoundAndNothingChanges` |
| Reservation confirm | `POST /api/v1/reservations/{id}/confirm` | `ConfirmIT.anotherGuestsReservationIs404AndACancelledOneIs409` |
| Reservation cancel | `POST /api/v1/reservations/{id}/cancel` | `CancelIT.expiredIs410AndAnotherGuestsIs404` |
| Reservation list | `GET /api/v1/reservations` | `ReservationListIT.upcomingAndPastSplitTheGuestsReservationsAndNeverShowAnotherGuests` |
| Idempotency key | `POST /api/v1/reservations` | `IdempotencyIT.theSameKeyFromAnotherGuestIsAnotherReservation` |

A new resource is not done until it has a row here.

**Abuse limits.**
- `RateLimitIT`: per-guest bucket on reservation POSTs gives 429 `RATE_LIMITED` with `Retry-After`. Buckets are per guest, 401/403 don't consume tokens, and the limiter fails open when Redis is down.
- `ActiveHoldCapIT`: the 6th active hold gets 429 `TOO_MANY_ACTIVE_HOLDS`. Expired and cancelled holds don't count, and replays are never rejected. 10 parallel holds against 4 active ones give exactly 1 success.

## Event delivery (story 3.1)
- `OutboxEventsIT`: hold, cancel and expiry each write exactly one event in their own transaction, with no personal data. A replayed key writes none, and a sold-out hold rolls its event back with the reservation.
- `OutboxRelayIT`: records carry their key and headers, and rows are marked published. One aggregate's events arrive in order. A record that is too large is parked without blocking the rows behind it. Two concurrent relays publish every event exactly once. Also covers the lag/parked gauges and retention.
- `IdempotentConsumerIT`: a duplicate is handled once. Transient failures are retried, then the record is dead-lettered with its original value and headers (no exception message or stack trace) and no claim row. A missing event id or a tombstone goes to the DLT with no retry. A held reservation reaches the notification consumer end to end through the relay.

## Search index (story 3.2)
- `HotelSearchIndexIT`: alias bootstrap is race-safe; upserts need the alias and recreate it when missing; the swap is atomic and removes old and orphaned indices; bulk chunking and rejected documents.
- `SearchIndexerIT`: hotel create/edit and a rate change flow through the relay and the `search-indexer` to the document (exact min price per month); retiring the hotel removes it.
- `ReindexIT`: PLATFORM_ADMIN only (401/403); the new index holds active hotels only and the alias moves; a held lock gives 409 `REINDEX_IN_PROGRESS` and creates nothing; a hotel renamed and another retired *after* their page was read are correct after the catch-up (fails if the reindex runs in one transaction).
- `JdbcReindexLockIT`, `JdbcRecentCatalogChangesIT`: lock held only during the work and released after a failure; the catch-up query's window and filtering.
- Unit: listener branches (payload hotelId, unknown type skipped, poison → DLT before claim); retry classification (ES outage and transient DB errors retried without limit, everything else bounded → DLT).

## Public search (story 3.3)
- `SearchIT`: anonymous 200 with exact NUMERIC totals and nightly prices, cheapest fitting room type, price order; sold-out night and too-big party drop the hotel; exact min/max; breaker forced open → 200 `degraded: true` from Postgres; every invalid parameter → 400 `VALIDATION_FAILED`, including raw values only Postgres would refuse (NUL, a year it cannot store, check-in past the 180-day window); HEAD is public, POST is not.
- `HotelSearchQueryIT`: filters, inclusive max-price pre-filter incl. a stay crossing into a cheaper month and the half-cent `scaled_float` bound, sort and paging, unmapped month, missing alias → outage. Min-price pre-filter (search minPrice fix): bound on each month's dearest rate, a 1.10 float bound, a stay crossing months, page 0 filled behind more cheap hotels than a page, old-shape priced documents kept, unpriced ones not.
- `SearchIT#minPriceFindsHotelsInRangeOnTheFirstPageBehindMoreCheapHotelsThanAPage` (red without the pre-filter: empty page 0). `HotelSearchIndexIT`: live mapping upgrade is idempotent; an upsert refused by a stale mapping upgrades it and succeeds. `MonthlyPricesIT`: min and max per month in one query.
- Vitest (search page): an empty page with `hasMore` announces "No hotels on this page, more available" and offers "load more"; an empty last page says "No hotels".
- `StayAvailabilityIT`, `SearchableRoomTypesIT`: batched half-open stay totals; capacities and the fallback city page.
- Unit: breaker (outages open it, other errors never do, half-open close/reopen, slow calls), query timeout against a server that never answers, `SearchService` merge/price/fallback/latency tags, criteria bounds.

## Hotel page (story 4.3)
- `HotelPageIT`: anonymous GET/HEAD, exact stay totals and per-night prices, available cheapest first then TOO_SMALL / SOLD_OUT, inactive or unknown hotel → 404, every invalid stay → 400 (incl. guests 31, rooms 10, 31 nights, outside the window), deeper paths not public. `StayNightsIT`: one half-open read of inventory and rates, missing rows as nulls.
- `HotelPageCacheIT`: second call within 30 s returns the first body after the night was sold out and repriced; key and TTL in Redis; rooms is part of the key; 404 writes no key; the use case bean is not a transactional proxy. `HotelPageCacheRedisDownIT`: same flows with Redis unreachable → 200 from Postgres.
- Unit: cache wire format (scales, nulls, order, every unreadable value a miss), one WARN without a stack trace per failure, cache-aside order, page rules.
- Vitest: strict `SearchApi.hotel` mapping (404 its own outcome), page states (invalid stay → no request, loading, 404, 400, error + retry), stay change keeps the header and focuses the Rooms heading, one request when id and stay change together, card "See rooms" link.

## Hold and confirm in the web app (story 4.4)
- `ReservationDetailIT`: own reservation with hotel and room type names and the frozen policy; another guest's id and an unknown id → the same 404; anonymous → 401, admin token → 403, malformed id → 400; a held reservation past its end is returned as stored; a retired hotel keeps its names; confirm leaves the expiry unchanged. `ViewReservationServiceTest`: mapping and ownership.
- Vitest: `ReservationApi` strict mapping of every status (201/409/429/402/410/404/400/401/5xx/timeout) and the `Date` header; `HoldKeyStore` (one key per attempt, 9-minute age, unreadable values); hotel page Reserve (sign-in return, one hold per attempt, sold-out overlay); hold page (summary, countdown with server offset both ways, minute announcements, expiry swaps the form and moves focus, test cards only, token from the last four digits, double click sends one confirm, every confirm outcome, unknown outcome at the end re-reads and never says expired, late answer for a left hold ignored); confirmation page; `demo-card`, `hold-clock`, `reservation-view` units.
- Manual browser run (2026-12-07, local stack, French): anonymous Reserve → Keycloak → back with the stay; declined test card keeps the form; approved card → confirmation page, Back skips the hold page, email in Mailpit; hold shortened to 20 s in the local DB → countdown from server time, expired state with focus on its heading; no console errors. Playwright follows in story 4.6.

## My reservations and cancel in the web app (story 4.5)
- `ReservationListIT`: upcoming/past split per guest, never another guest's rows; a HELD with no expiry and a live HELD ending today land in past; stored fields and catalog names on each item; empty pages for a new guest; same check-in ordered by creation, `hasMore`; `size` 50 accepted; every invalid parameter → 400 `VALIDATION_FAILED`; anonymous 401, admin 403. `ListReservationsServiceTest`: one clock reading, `size + 1` fetch, one batched label lookup per page.
- Vitest: `ReservationApi.list` and `cancel` strict mapping (every refund value, `status` must be CANCELLED, 404/410/409/401/400/5xx/network/timeout); list cards and merge; My reservations page (two sections with their own states, load more with focus on the first new card, live hold with Continue to payment, 401 once); reservation page cancel: refund preview on the server clock both ways, focus on Keep, Escape/Keep send nothing, one request for a double click, each refund outcome, pending recheck, 410/404 reload, 401, error notice, dialog closed by the browser mid-request, late answer ignored. jsdom has no `<dialog>`, so the spec polyfills it: modal behaviour is checked in the browser run.
- Manual browser run (2026-12-08, local stack, French): list and load more (21 seeded past rows, removed after); a new hold shows Continue to payment, paid with a test card; free cancel (real Escape closes the modal, focus returns; confirm → refunded, payment REFUNDED, email in Mailpit); cancel after the free window (moved to the past in the local DB) → non-refundable, payment stays CAPTURED; no console errors. Playwright follows in story 4.6.

## Browser E2E (story 4.6)
Playwright 1.65, Chromium, `fr-FR`, time zone Africa/Casablanca, one worker; specs in `web/e2e/*.e2e.ts`, run guide in
`web/e2e/README.md`. They run against the production web image (nginx, CSP) behind a same-origin proxy, the API jar
with a 1-minute hold and a 5-second expiry job, and the compose stack (Keycloak, Postgres, Kafka, ES, Mailpit).
Each test creates its own one-room Marrakech hotel through the admin API and retires it afterwards.

| Spec | Checks |
|---|---|
| `book.e2e.ts` | Sign in, search from the home form, the run's hotel in results, Reserve → hold summary (hotel, room, nights and dates, total), test card → confirmation with the same summary, "Confirmée" under "À venir", confirmation email in Mailpit |
| `sold-out.e2e.ts` | A second guest holds the only room; the first guest's Reserve gets 409 → "just taken" notice and "Complet pour ces dates", still complete after reload; second guest has one hold, first guest none (fully loaded lists only) |
| `expired.e2e.ts` | Countdown from ≤ 01:01 runs out → expired heading with focus, form gone; reload → server says EXPIRED; "Expirée" under past; expiry email; the room is bookable again |
| `cancel.e2e.ts` | Hotel page → Reserve → test card → confirmation; "Annuler la réservation" → dialog with the free-cancellation line (whole total) and both buttons; confirm → cancelled heading and refund line (refunded or pending); "Annulée" under past, absent from "À venir" (fully loaded); cancellation email; the room is bookable again (new hold, left to expire) |
| `smoke.e2e.ts` | Sign-in, admin setup and Mailpit reachable |

```bash
docker compose up -d && bash web/e2e/stack-up.sh && (cd web && npm run e2e); bash web/e2e/stack-down.sh
```
CI: job `e2e` on `main` only, report, videos and traces uploaded as `e2e-report`. Local run before merge: three
green full runs in a row. Not covered yet: admin bulk edit (no admin UI).

## Guest emails (story 3.4)
- `NotificationOutboxIT`: Kafka → `email_outbox` through the real `notification` listener: Confirmed gives one PENDING row; Held and unknown types are claimed with no row; a duplicate gives one row.
- `EmailOutboxIT`, `ReservationContactsIT`: ON CONFLICT, MANDATORY transaction, FK, CHECKs, no PII columns, partial index; contact lookup.
- `MailpitIT` (Mailpit Testcontainer, inbox read through its API): one bilingual `multipart/alternative` email with Message-ID `<event-id@nuzul>`; a superseded row is SKIPPED with no email; SMTP down → retried, then sent; max attempts → FAILED; retention deletes old SENT/SKIPPED and keeps FAILED.
- Unit: backoff and stale rule, status transitions, poison row and bad address, template rendering (both languages, escaping, MAD rounding, CR/LF in the subject), outage retry vs DLT classification for the consumer, metrics, no guest name or address in logs or `last_error`, and email masking in log output.

## Guest app shell and login (story 4.1)
- Vitest: `config.json` validation (hostile issuer/API values refused), bilingual startup error; WCAG AA contrast of every text token in both schemes; theme and language choice order and blocked storage; FR/EN key parity; translated titles.
- Auth: in-memory storage keeps tokens out of Web Storage; a callback runs through the **real** library with WebCrypto-signed tokens (verifier restored, return path landed, no library navigation, storages empty); startup caps (5 s silent, 30 s code exchange), late silent sign-in restarts renewal; interceptor origin/path matching incl. look-alike hosts and `//host`; return-path open-redirect cases; `roleGuard`.
- `web/nginx/test-config.sh` (CI): every CSP directive, `config.json` content, hostile env values stop the container; the optional PrimeUI license key is written only when set (story 6.6).
- Manual browser run (2026-12-01, local Keycloak): sign in (S256, `ui_locales`), reload signs back in silently, FR/EN switch, dark mode, sign out ends the Keycloak session, return path after login; repeated on the nginx image under its CSP with no violations. Playwright follows in story 4.6.

## Observability (story 6.3)
- `TraceContinuityIT`: one trace from HTTP through SQL, the outbox row (`trace_parent`), the relay, the producer and the consumer; actuator calls make no trace.
- `MicrometerReservationMetricsTest`, `OversellBlockedMetricTest` and the reservation service tests (`RecordingOutcomes`): each outcome counted once, replays not counted as holds, a refused oversell counted and still rethrown.
- `ObservationConfigTest`: SQL and security spans under a dropped run or actuator call are dropped (they were root traces before); Redis commands dropped; the relay's Kafka send under the dropped scheduled run is kept.
- `NuzulApiApplicationTests`: `/actuator/prometheus` is public in-cluster and exposes the booking meters and latency histogram.
- `deploy/observability/alerts-test.yaml` (promtool, CI job `deploy`): each alert fires on its condition and stays quiet otherwise.

## Coverage
JaCoCo ≥ 80 % lines on `api` (CTS rule 6), enforced by the Sonar quality gate, which also requires 0 new bugs or vulnerabilities and ≤ 3 % duplication.

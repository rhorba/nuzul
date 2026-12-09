# Architecture: Nuzul

Owner: Software Architect · Status: DRAFT

## 1. Overview
A monorepo with two deployables: `api/` (Spring Boot 4.1, Java 21, Maven wrapper) and `web/` (Angular SPA served
by nginx). The infrastructure lives in `deploy/helm/nuzul` and `infra/terraform/aws`. The runtime picture is in
`system-design-nuzul.md`, Step 3.

## 2. Architecture decision records
### ADR-1: Modular monolith with Spring Modulith
**Context:** one developer; the hold and its outbox event must share a DB transaction.
**Decision:** one Spring Boot app with modules `catalog`, `inventory`, `reservation`, `payment`, `search`,
`notification` and `shared`. `ApplicationModules.verify()` runs in a test, so a module that reaches into another's internals fails the build.
**Consequence:** a later split into services follows the module lines. Spring Modulith also gives the event publication registry.

### ADR-2: Hexagonal inside each module
`domain` (pure Java, no Spring) → `application` (use cases, ports) → `adapter.in.web` and `adapter.out.persistence/es/kafka/s3`.
The pattern is the same as LawFirm, so the owner can defend it in an interview.

### ADR-3: Persistence through Spring Data JPA, plus native SQL for the guard
JPA for CRUD. The inventory guard is a `@Modifying @Query(nativeQuery = true)` statement, because the predicate under the row lock *is* the design.
Flyway owns the schema; `ddl-auto=validate`.

### ADR-4: Outbox → Kafka via a scheduled poller
An `outbox_event` row is written in the business transaction, and a `@Scheduled` poller publishes and marks it with `FOR UPDATE SKIP LOCKED`.
Consumers are idempotent: they record each processed event id.

*As built (story 3.1):*
- **Writing.** `OutboxPort.append` requires an open transaction (`MANDATORY`). Payloads carry ids, status and money as a string, never guest PII.
- **Relay.** `OutboxRelay` runs under ShedLock in one transaction per run. It sends rows in order and acknowledges each one, keyed by `aggregate_id` so one aggregate's events stay ordered. A row that fails for a permanent reason is parked after `app.outbox.max-attempts`, and the rows of other aggregates keep flowing. Published rows are deleted after `app.outbox.retention`. Every record has an `event-id` header (the row id) and an `event-type` header.
- **Consuming.** `IdempotentConsumer.handleOnce` inserts `(consumer, event_id)` into `processed_event` (`ON CONFLICT DO NOTHING`) in the same transaction as the handler, so a handler failure rolls the claim back. The single `DefaultErrorHandler` retries 3 times (0.5, 1, 2 s), then publishes to `<topic>.DLT` on the same partition. A bad header or payload goes to the DLT at once. DLT records keep only the exception class names: messages and stack traces are dropped because they can carry PII. Offsets are committed per record. The consumer name is also the consumer group, so it must never be renamed (a new group replays the whole topic).

### ADR-8: Public search: the index picks candidates, Postgres decides; breaker falls back to Postgres (story 3.3)
**Context.** `GET /api/v1/search` must never show a hotel that cannot take the stay or a price that is not the real one,
yet Elasticsearch only holds the cheapest rate per month and is updated asynchronously. Search must also survive an
Elasticsearch outage without failing the guest app.

**Decision.**
- Elasticsearch filters (city, stars, all amenities, a coarse max-price pre-filter over every month the nights touch,
  widened by half a cent for `scaled_float` flooring) and orders one page by the check-in month's price, then id.
- Postgres then decides for that page only, in two batched queries: room types that fit (`capacity × rooms ≥ guests`) and
  exact NUMERIC stay totals for those free and priced every night of [checkIn, checkOut). The exact min/max nightly
  filter runs on those totals; each hotel shows its cheapest in-range room type. A page can therefore come back short.
- *As built (search minPrice fix):* a coarse min-price pre-filter too: a hotel stays a candidate if some month the
  nights touch has a dearest rate (`maxPriceByMonth`) ≥ minPrice − half a cent — a stay's average nightly price can
  never exceed its dearest night. Documents indexed before `maxPriceByMonth` existed (no max for any stay month, but a
  min) stay candidates until reindexed. Before this, minPrice ran only after paging, so cheaper hotels could fill a
  page that then came back empty with `hasMore`. The web app still handles an empty page with `hasMore` by offering
  "load more".
- A Resilience4j `search` breaker sits in the Elasticsearch adapter (the application only sees
  `SearchUnavailableException`). Unreachable cluster, a 1 s per-search timeout, 429/5xx and a missing alias count as
  outages; slow calls (≥ 500 ms, must stay below the timeout) count too; other errors are bugs and never open it.
  Unavailable or open → the page comes from Postgres (active hotels in the city by name, no amenity filter), marked
  `degraded: true`.
- The timeout is a bounded wait on the async client plus `cancel()` (aborts the HTTP exchange): the Rest5 client's
  per-request `RequestConfig` response timeout is ignored by the async HttpClient 5.

**Rejected.**
- Availability or exact prices in the index: inventory changes on every hold; the index would always be stale.
- Resilience4j Spring Boot starter: none exists for Boot 4; the core library is wired by hand.
- Fallback that also filters amenities in SQL: YAGNI while the fallback is a rare, degraded mode.

**Consequences.** `hasMore` reflects the candidate source, not what survived. Deep paging is capped at the 10 000-result
window. Breaker state and `search.latency{degraded,outcome}` are Micrometer meters. The endpoint is not rate-limited
in the app (ingress limit, Sprint 6; risks log).

### ADR-7: Search reindex by alias swap, with an outbox catch-up (story 3.2)
**Context.** The hotel index must be rebuildable (mapping change, data loss) with no window where search is empty or
half-built, while the `search-indexer` keeps applying live catalog changes.

**Decision.** A synchronous, single-flight `POST /api/v1/admin/search/reindex` builds a fresh `hotels-<ts>` index beside
the live one, then swaps the `hotels` alias in one atomic `_aliases` request. Live writes always go through the alias.
Writes the listener makes between a page read and the swap land in the old index and would be lost at the swap, so after
it the reindex re-syncs every hotel with a catalog `outbox_event` row created since its start (DB clock − 1 minute; the
margin covers transactions that appended before the start but committed later).

**Rejected.**
- Listener dual-writes to the in-progress index: every replica would need to discover it (shared state or a migration).
- One transaction around the whole reindex: JPA's persistence context hands the catch-up the entity it cached during
  paging, so mid-reindex edits were re-written stale. Reads run in their own short transactions; only the lock lives on
  a dedicated connection.
- Async job + status table, ES external versioning: YAGNI at this catalog size.

**Consequences.** Edits during a reindex reach search a few seconds late. The session lock assumes a direct Postgres
connection (no PgBouncer transaction pooling) and no `idle_session_timeout` shorter than a reindex. The indexer retries
Elasticsearch outages (IO, 429, 5xx) and transient Postgres errors without limit (1 s → 30 s, rate-limited WARN); a
persistent failure therefore stalls the partition, visible as `search-indexer` consumer lag (risks log).

### ADR-9: Guest emails through an email outbox drained by a ShedLock sender (story 3.4)
**Context.** Confirmed, cancelled and expired reservations email the guest. Reservation events carry no PII (ADR-4),
and SMTP is slow, can be down for long, and is not transactional, so the Kafka consumer must not send mail itself:
an SMTP outage would burn its 3 retries and dead-letter the event, losing the email.

**Decision.**
- The `notification` consumer (name fixed, ADR-4) only inserts an `email_outbox` row (ids only, V7) inside its
  `handleOnce` claim. Held and unknown types are claimed with no row. Its container retries Postgres outages without
  limit (shared `ListenerErrorHandlers.withOutageRetry`, as the search indexer), so a DB failover never drops an email.
- `EmailSenderJob` (ShedLock `notification-sender`) claims one due row per short transaction
  (`FOR UPDATE SKIP LOCKED`), reads guest contact data through reservation's published `ReservationContacts` and the
  hotel through `HotelSnapshots`, renders bilingual (French, then English) Thymeleaf HTML + text, sends
  `multipart/alternative`, and marks the row in the same transaction.
- **Stale rule** (owner decision): a row is sent only if the reservation's current status still equals its kind;
  otherwise (e.g. a confirmation still retrying after the guest cancelled) it becomes `SKIPPED`.
- Failures: attempts + 1, backoff min(30 s × 2^(n-1), 30 min), `FAILED` after 8 (≈ 2 h); a malformed address is
  `FAILED` at once; an unexpected error counts as a failure so one poison row cannot block the queue. `last_error`
  holds the exception class name only.
- `notifications_sent_total{kind,outcome}` and the `notifications.failed` gauge; mail health is off (an SMTP outage
  delays email, it does not make the API unhealthy).

**Consequences.**
- At-least-once: a crash between the SMTP server accepting a message and the commit resends it. The Message-ID is
  `<event-id@nuzul>`, so receiving servers can drop the duplicate. Without SMTP transactions this cannot be closed.
- No guest locale is stored: one bilingual email covers FR/EN (YAGNI).
- The sender holds one row lock and one pooled connection during an SMTP exchange (5 s per socket operation).

### ADR-5: Auth through Keycloak; the API is a resource server
The Angular app uses the OIDC code flow with PKCE (angular-auth-oidc-client). The API validates JWTs and maps realm roles to authorities.
Hotel-admin scope is checked in the DB (`hotel.owner_sub = jwt.sub`), never from a claim alone.

*As built (story 4.1):* the SPA keeps every token in memory (a custom `AbstractSecurityStorage`); only PKCE verifier,
state and nonce cross the Keycloak redirect in `sessionStorage`, and are removed when read back. Renewal and the
sign-in check after a reload use a hidden `prompt=none` iframe (`silent-renew.html`), not refresh tokens:
angular-auth-oidc-client 22 uses one mechanism per config, and an in-memory refresh token does not survive a reload.
The startup check runs before the first navigation and never blocks it (5 s cap, 30 s for a code exchange); Keycloak
down means signed out. `AuthService` exposes signals (`isAuthenticated`, `displayName`, `roles`); components never touch
the library. A functional interceptor sends the token only to the configured API origin and path; `roleGuard` sends a
signed-out user to login and shows the not-found page to a user without the role (mirrors the API's 404, not 403).
Trade-off: the iframe needs Keycloak's session cookie in a frame, so the SPA and Keycloak must be same-site in prod.

### ADR-6: Angular with standalone components and signals; PrimeNG for components
PrimeNG appears in Moroccan ESN stacks and matches the owner's PrimeFaces history. No NgRx: signals and services are enough (YAGNI).

*As built (story 4.1):* runtime settings come from `/config.json` (written by the nginx image from `WEB_*` env vars at
container start, validated before bootstrap), so one image serves every environment. "Riad calm" tokens live in one TS
file feeding the PrimeNG preset and `--p-nuzul-*` CSS variables (WCAG AA contrast is a unit test). i18n: Transloco with
FR/EN messages as typed TS objects (a missing English key fails the build), loaded as lazy chunks before first render.

## 3. Package layout (api)
```
ma.nuzul
 ├─ catalog/{domain,application,adapter}
 ├─ inventory/…   reservation/…   payment/…   search/…   notification/…
 └─ shared/{web/ProblemDetails, outbox, idempotency, security}
```

## 4. Data model
See `database-nuzul.md`.

## 5. API design
See `system-design-nuzul.md`, Step 2. springdoc serves `/v3/api-docs`, and the Angular client types are generated from it with openapi-typescript.
*As built (story 4.2):* the spec is committed as `web/openapi/nuzul-api.json` (keys sorted; `servers` and springdoc's
order-dependent `operationId`s dropped). `OpenApiSnapshotIT` fails when the live spec differs (regenerate with
`-Dopenapi.write=true`), and the web CI job regenerates `schema.d.ts` (`npm run api:types`) and fails on a diff. springdoc
marks response fields optional, so `SearchApi` maps responses into strict app models and rejects a malformed body.
openapi-typescript 7 declares TypeScript 5: a `package.json` override points its peer at the app's TypeScript 6.

*As built (story 4.3):* the public hotel page lives in `search`, which reads two published module APIs:
`catalog.PublicHotels` (ACTIVE hotel and room types) and `inventory.StayNights` (per-night free rooms and rates).
The 30 s Redis cache is a port (`search.application.HotelPageCache`) with its adapter in `search.adapter.out.redis`.
In the web app the page reuses the search form in a stay-only mode and the shared `parseStay` rules.

*As built (story 4.4):* `GET /reservations/{id}` is a read use case in `reservation` (`ViewReservationUseCase`) that
names the hotel and room type through a published `catalog.RoomTypeLabels` API, so no module reads another's tables.
In the web app `ReservationApi` maps every outcome into a strict union (`ReservationResult`); the hold page
(`/reservations/:id/hold`) and the confirmation page (`/reservations/:id`) are lazy routes behind the `GUEST` guard and
share `reservation-view` (which status shows which state) and `reservation-summary`. The countdown (`HoldCountdown`,
provided per page) corrects the client clock with the response `Date` header.

*As built (story 4.5):* the guest's list is a second read use case in `reservation` (`ListReservationsUseCase`,
`ReservationScope` UPCOMING|PAST) on the collection path `GET /reservations`. The service reads the shared `Clock` once
(instant and Casablanca date from the same reading), fetches `size + 1` rows to know whether more exist, and names
hotels and room types for the whole page in one batched `RoomTypeLabels.findAll` call. Cancel reuses the existing
`CancelReservationUseCase` (story 2.3). In the web app `/reservations` (My reservations, header link for `GUEST`) is a
lazy route with one load pipeline per section; the cancel dialog lives on `/reservations/:id` (native `<dialog>`), and
`ReservationApi.cancel` maps the answer into the same strict `ReservationResult` union.

## 6. Security
See `security-nuzul.md`.

## 7. Infrastructure
Local: `docker compose` with Postgres, Redis, ES, Kafka (KRaft), Keycloak, Mailpit and MinIO (the S3 stand-in).
Prod: k3s with a Helm chart; managed AWS S3 + CloudFront. See `devops-nuzul.md`.

## 8. Technical risks
| Risk | Mitigation |
|---|---|
| Testcontainers with ES + Kafka slow down CI | Singleton containers per JVM; test slices for unit layers |
| Keycloak config drift | Realm exported to `deploy/keycloak/realm-nuzul.json`, imported on start |

# Database Design: Nuzul

Owner: DBA · Status: DRAFT

## 1. Database selection
PostgreSQL 16 is the source of truth: transactions, row locks and CHECK constraints carry the no-oversell guarantee.
Elasticsearch holds a rebuildable projection and Redis holds disposable data. Neither one is ever authoritative.

## 2. Schema (Flyway V1)
```sql
CREATE TABLE hotel (
  id UUID PRIMARY KEY, owner_sub TEXT NOT NULL, name TEXT NOT NULL, city TEXT NOT NULL,
  address TEXT, stars SMALLINT CHECK (stars BETWEEN 1 AND 5), amenities TEXT[] NOT NULL DEFAULT '{}',
  lat NUMERIC(9,6), lon NUMERIC(9,6), status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), version INT NOT NULL DEFAULT 0);

CREATE TABLE room_type (
  id UUID PRIMARY KEY, hotel_id UUID NOT NULL REFERENCES hotel(id),
  name TEXT NOT NULL, capacity SMALLINT NOT NULL CHECK (capacity > 0), bed_config TEXT);
-- V6 (story 3.2): Postgres does not index FK columns; the search indexer reads a hotel's room types by hotel_id
-- on every catalog event and per reindex page.
CREATE INDEX room_type_hotel ON room_type (hotel_id);

CREATE TABLE room_inventory (
  room_type_id UUID NOT NULL REFERENCES room_type(id), night DATE NOT NULL,
  total INT NOT NULL CHECK (total >= 0), reserved INT NOT NULL DEFAULT 0,
  PRIMARY KEY (room_type_id, night),
  CONSTRAINT inventory_no_oversell CHECK (reserved >= 0 AND reserved <= total)
) PARTITION BY RANGE (night);          -- monthly partitions managed by pg_partman (see §2.1)

CREATE TABLE rate (
  room_type_id UUID NOT NULL REFERENCES room_type(id), night DATE NOT NULL,
  price_mad NUMERIC(10,2) NOT NULL CHECK (price_mad > 0), refundable BOOLEAN NOT NULL DEFAULT true,
  free_cancel_hours INT NOT NULL DEFAULT 48, PRIMARY KEY (room_type_id, night));

CREATE TABLE reservation (
  id UUID PRIMARY KEY, guest_sub TEXT NOT NULL, hotel_id UUID NOT NULL REFERENCES hotel(id),
  room_type_id UUID NOT NULL REFERENCES room_type(id),
  check_in DATE NOT NULL, check_out DATE NOT NULL, rooms SMALLINT NOT NULL CHECK (rooms > 0),
  status TEXT NOT NULL CHECK (status IN ('HELD','CONFIRMED','CANCELLED','EXPIRED')),
  total_mad NUMERIC(12,2) NOT NULL, hold_expires_at TIMESTAMPTZ, idempotency_key UUID NOT NULL,
  guest_name TEXT NOT NULL, guest_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), version INT NOT NULL DEFAULT 0,
  CONSTRAINT reservation_half_open_dates CHECK (check_out > check_in),
  CONSTRAINT reservation_idem UNIQUE (guest_sub, idempotency_key));
CREATE INDEX reservation_expiry ON reservation (hold_expires_at) WHERE status = 'HELD';
CREATE INDEX reservation_guest ON reservation (guest_sub, created_at DESC);

CREATE TABLE payment (id UUID PRIMARY KEY, reservation_id UUID NOT NULL REFERENCES reservation(id),
  provider_ref TEXT, status TEXT NOT NULL, amount_mad NUMERIC(12,2) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
-- V2 (story 2.2): closed status set + at most one active payment per reservation (the double-charge guard).
ALTER TABLE payment ADD CONSTRAINT payment_status CHECK (status IN ('PENDING','CAPTURED','FAILED','REFUNDING','REFUNDED'));
CREATE UNIQUE INDEX payment_one_active ON payment (reservation_id) WHERE status IN ('PENDING','CAPTURED');
-- V3 (story 2.3): the cancellation policy, frozen at hold time like total_mad (backfilled from rates).
ALTER TABLE reservation ADD COLUMN refundable BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN free_cancel_until TIMESTAMPTZ;  -- NULL = never free
-- V4 (story 2.4): ShedLock's lock table (one replica runs hold expiry; times from the DB clock).
CREATE TABLE shedlock (name VARCHAR(64) PRIMARY KEY, lock_until TIMESTAMPTZ NOT NULL,
  locked_at TIMESTAMPTZ NOT NULL, locked_by VARCHAR(255) NOT NULL);

CREATE TABLE outbox_event (id UUID PRIMARY KEY, aggregate TEXT NOT NULL, type TEXT NOT NULL,
  payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), published_at TIMESTAMPTZ);
CREATE INDEX outbox_unpublished ON outbox_event (created_at) WHERE published_at IS NULL;
-- V5 (story 3.1): relay bookkeeping. aggregate_id = Kafka key (per-aggregate order); a row failing for a
-- non-retriable reason is parked at app.outbox.max-attempts; published rows are deleted after app.outbox.retention.
ALTER TABLE outbox_event ADD COLUMN aggregate_id UUID NOT NULL,
  ADD COLUMN attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0), ADD COLUMN last_error TEXT;

-- Consumer dedup (story 3.1): IdempotentConsumer inserts (consumer, event_id) ON CONFLICT DO NOTHING in the handler's
-- transaction; a handler failure rolls the claim back, so the retry is handled.
CREATE TABLE processed_event (consumer TEXT, event_id UUID, PRIMARY KEY (consumer, event_id));

-- V7 (story 3.4, ADR-9): guest emails waiting to be sent. Filled by the "notification" consumer in its claim
-- transaction, drained by the ShedLock email sender. Ids only, no PII: name and address are read from
-- reservation when the email is sent. SENT/SKIPPED rows are deleted after app.notification.retention; FAILED kept.
CREATE TABLE email_outbox (id UUID PRIMARY KEY, event_id UUID NOT NULL UNIQUE,  -- event_id = Message-ID
  reservation_id UUID NOT NULL REFERENCES reservation(id),
  kind TEXT NOT NULL CHECK (kind IN ('CONFIRMED','CANCELLED','EXPIRED')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','SKIPPED','FAILED')),
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0), next_attempt_at TIMESTAMPTZ NOT NULL,
  last_error TEXT,  -- exception class name only, never a message
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ);
CREATE INDEX email_outbox_due ON email_outbox (next_attempt_at) WHERE status = 'PENDING';

-- V9 (story 5.3): confirmed hotel photos only; the bytes live in S3. object_key is the server-generated
-- hotels/{hotel_id}/{uuid}.{ext}, UNIQUE so a key is confirmed once (a second confirm answers 409
-- PHOTO_ALREADY_CONFIRMED). At most app.photo.max-per-hotel (30) rows per hotel, counted under the hotel row's lock (FOR NO KEY UPDATE).
CREATE TABLE hotel_photo (id UUID PRIMARY KEY, hotel_id UUID NOT NULL REFERENCES hotel(id),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX hotel_photo_hotel ON hotel_photo (hotel_id, created_at);  -- list oldest first, and count for the cap
```

### 2.1 Partitioning (pg_partman)
- `V1__schema.sql` installs `pg_partman` in schema `partman` and calls
  `partman.create_parent('public.room_inventory', 'night', '1 month', p_premake => 18)`.
  This premakes 18 months on either side of the current month, plus `room_inventory_default`, which catches
  any night outside the window so an insert never fails for a missing month.
- The `pg_partman_bgw` background worker (`shared_preload_libraries`, hourly, db and role `nuzul`) runs
  `partman.run_maintenance_proc()` to premake future months. No application-side job is needed.
- Needs the custom image `deploy/postgres/Dockerfile` (Postgres 16 bookworm + `postgresql-16-partman`). It's used
  by compose and Testcontainers, and pushed to GHCR as `nuzul-postgres`. The bgw settings live in the image's
  `postgresql.conf.sample`, so no `-c` flags are needed.
- **DEFAULT partition guard**: a row in `room_inventory_default` for a future month blocks pg_partman from creating
  that month, and maintenance then fails every hour. So the API refuses inventory and rate nights beyond the
  180-day booking window (story 1.3), which keeps every real night inside the premade months.
- **Privileges**: `pg_partman` is not a trusted extension. Compose and Testcontainers run Flyway as superuser.
  On CloudNativePG, create `partman` and the extension in `bootstrap.initdb.postInitApplicationSQL`; V1 uses
  `IF NOT EXISTS`, so it then skips them. The CNPG cluster needs a pg_partman-enabled operand image.
- Retention of past partitions is not configured yet (YAGNI). Add `part_config.retention` when archiving is needed.

## 3. Rules that must not be undone
1. `inventory_no_oversell` is the last line of defence. Never drop it to "fix" a failing request.
2. Night ranges are **half-open** `[check_in, check_out)`. Checkout day is not a night stayed.
3. Money is `NUMERIC`, never `float`. Totals are computed in SQL from `rate` rows at hold time and frozen on the reservation.
4. Hold expiry decrements inventory in the **same transaction** as the status change.
5. Every writer of `room_inventory` (bulk upsert, reserve, expiry/cancel release) locks rows in **ascending `(room_type_id, night)` order**: nights ascending within a room type, and a transaction that touches several room types takes them in `room_type_id` order. Concurrent writers over overlapping rows then wait for each other and cannot deadlock.
6. `total` is in every reserve's SET list, written back unchanged (system design, guard section). Any future trigger or CDC filter on capacity changes must use `WHEN (OLD.total IS DISTINCT FROM NEW.total)` or compare before/after values, never `UPDATE OF total`.

## 4. Integrity tests (Testcontainers)
They assert that the DB refuses bad writes: oversell, a negative reserved count, `check_out <= check_in`, a duplicate idempotency key, an unknown status.

## 5. Elasticsearch index `hotels`
`{id, name(text+keyword), city(keyword), location(geo_point), stars, amenities(keyword[]), minPriceByMonth(object), maxPriceByMonth(object)}`.
Strict mapping; `minPriceByMonth` / `maxPriceByMonth` keys are `yyyy-MM` (cheapest / dearest `rate.price_mad` per
calendar month over the next 12 months, as `scaled_float`; one grouped query, `MonthlyPrices`). A projection, never authoritative: every write is rebuilt from Postgres.

*As built (story 3.2):*
- **Alias.** Reads and live writes use the alias `hotels` (`app.search.alias`); the concrete indices are
  `hotels-<UTC timestamp>`. Live writes use `require_alias`, so a missing alias can never auto-create a concrete
  `hotels` index; instead the indexer recreates the alias (`ensureAliasExists`) and retries once.
- **Live sync.** Consumer `search-indexer` on `catalog-events` (`HotelChanged`, `RoomTypeChanged`,
  `HotelPricesChanged`, all keyed by hotel). It takes `hotelId` from the payload (never the key, never `occurredAt`),
  re-reads `HotelSnapshots` + `MonthlyPrices`, and upserts, or deletes when the hotel is gone or INACTIVE.
- **Mapping upgrade (search minPrice fix).** At startup the app PUTs the file's mapping onto the live index when the
  alias exists (adds `maxPriceByMonth`, idempotent); if Elasticsearch was down then, the first upsert refused with
  `strict_dynamic_mapping_exception` re-applies it and retries once. Documents indexed before the upgrade have no
  max prices until they are re-indexed: **run the reindex once after deploying this change.**
- **Reindex.** `POST /api/v1/admin/search/reindex` (PLATFORM_ADMIN) — see architecture ADR-7. Single-flight via a
  session advisory lock `(hashtext('nuzul.search'), hashtext('reindex'))` on a dedicated connection (409
  `REINDEX_IN_PROGRESS`); keyset pages of 500 active hotels → bulk into a new index → one atomic `_aliases` request that
  moves the alias and deletes the old and orphaned `hotels-*` indices → catch-up from `outbox_event`.
- **Catch-up query** (no index needed: retention keeps the table small):
  `SELECT DISTINCT (payload->>'hotelId')::uuid FROM outbox_event WHERE aggregate IN ('hotel','room_type')
  AND created_at >= :reindexStart - interval '1 minute'` (start read from the DB clock).

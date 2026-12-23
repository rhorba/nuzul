# Browser E2E tests (Playwright)

The specs drive Chromium through the real stack: the production web image (nginx), the API, Keycloak, Postgres,
Kafka, Elasticsearch, Mailpit and MinIO (S3 for hotel photos, `photos.e2e.ts`: the browser PUTs straight to
http://localhost:9000, which the web image's CSP allows through `WEB_PHOTO_ORIGIN`/`WEB_UPLOAD_ORIGIN`). They are not part of `ng test` (Vitest runs `src/**/*.spec.ts` only); spec files
here end in `.e2e.ts`.

## Run locally

```bash
docker compose up -d                 # repo root; wait until healthy
bash web/e2e/stack-up.sh             # builds + starts web image and API, waits until both answer (~3-4 min cold)
cd web && npm run e2e                # all specs, one worker, in order
npm run e2e:report                   # HTML report (traces, videos)
bash web/e2e/stack-down.sh           # stops web, proxy and API; compose keeps running
```

First time only: `npx playwright install chromium` (in `web/`).

`stack-up.sh` options: `E2E_SKIP_WEB_BUILD=1` reuses the `nuzul-web:e2e` image, `E2E_SKIP_API_BUILD=1` reuses
`api/target/nuzul-api-*.jar`. API output goes to `web/e2e/.stack/api.log`.

## What stack-up.sh starts

| Piece | Where | Notes |
|---|---|---|
| e2e proxy (`nginx:1.29-alpine`) | http://localhost:4200 (bound to 127.0.0.1) | `/api/` → API on the host, the rest → web container ([proxy.conf](proxy.conf)) |
| web image `nuzul-web:e2e` | network `nuzul-e2e` only | `WEB_API_BASE_URL=/api`, issuer `http://localhost:8180/realms/nuzul`, client `nuzul-web`; `WEB_PRIMEUI_LICENSE` from the shell or the root `.env` when set |
| API jar | http://localhost:8080 | `APP_HOLD_MINUTES=1`, `APP_EXPIRY_INTERVAL=PT5S` |

Why a proxy: the API sends no CORS headers by design (same origin only, security doc §6), so the SPA can only
reach it on its own origin, as behind the production ingress. The SPA must be on port 4200: it is the only
redirect URI of the `nuzul-web` Keycloak client.

## CI

Job `e2e` in `.github/workflows/ci.yml`, on pushes to `main` only (after `api` and `web` pass): `docker compose up
--wait`, `npx playwright install --with-deps chromium`, `stack-up.sh`, `npm run e2e` (one retry), then artifact
`e2e-report` (`e2e/report/` + `e2e/results/`, kept 7 days) and the stack torn down. On failure the job prints the
last 200 lines of the API log. Open the report with `npx playwright show-report <unzipped>/report`.

## Settings

All optional; defaults are the local stack and the realm's demo users. They are read from the shell or CI
environment (`process.env`), not from `.env`: export them, or set them in the CI job. `.env.example` lists them.

**The E2E_* credentials must stay demo-only.** Videos record every sign-in, and traces of failed tests record the
typed password and the Bearer tokens; both end up in `e2e/results/`, the HTML report and CI artifacts.

| Variable | Default |
|---|---|
| `E2E_BASE_URL` | `http://localhost:4200` |
| `E2E_API_URL` | `http://localhost:8080` (helpers call the API directly; the browser goes through the proxy) |
| `E2E_MAILPIT_URL` | `http://localhost:8025` |
| `E2E_GUEST_USER` / `E2E_GUEST_PASSWORD` | `guest@nuzul.local` / `guest` |
| `E2E_ADMIN_USER` / `E2E_ADMIN_PASSWORD` | `admin@nuzul.local` / `admin` |

`CI=1` turns on one retry and forbids `test.only`.

## Specs

| File | Flow | Time |
|---|---|---|
| `book.e2e.ts` | guest signs in, searches Marrakech from the home form, finds the run's hotel (min and max price filter), reserves, pays with test card 4242…, sees the confirmation, the reservation under "À venir" and the confirmation email | ~20 s |
| `sold-out.e2e.ts` | guest A has the hotel page open; guest B (admin account, also GUEST) holds the only room; A's Reserve shows the "just taken" notice and "Complet pour ces dates", no hold; B has one hold, A none | ~40 s |
| `expired.e2e.ts` | guest holds the room, the countdown (≤ 01:01: the app reads server time from the whole-second Date header) runs out, the expired heading takes focus, the server says EXPIRED, the reservation is under "Passées et annulées", the expiry email arrives, the room is bookable again | ~80 s |
| `cancel.e2e.ts` | guest opens the run's hotel page, reserves, pays with test card 4242…, cancels from the confirmation page (dialog: free cancellation of the whole total), sees the cancelled heading and the refund (refunded or pending), the reservation as "Annulée" under "Passées et annulées" and not under "À venir", the cancellation email; the room is bookable again (the new hold is left to expire) | ~20 s |
| `smoke.e2e.ts` | sign-in, admin setup and Mailpit reachable | ~15 s |
| `calendar.e2e.ts` | admin opens the stay fixture's room type calendar from its room types page, bulk-sets 4 rooms at 1 234,50 MAD (not refundable) on 3 nights (last night included), sees the grid reload with rooms, available, price and refund policy; the night before the range is unchanged. The 409 "below reserved" path is left to unit tests (no reservation helper) | ~11 s |

Guest limits: each run leaves at most one live hold behind for the guest (book confirms its hold; expired waits its
hold out; cancel leaves its last hold to expire a minute later). The admin account's hold from `sold-out` expires a
minute later, after the test.

## Helpers (`support/`)

- `fixtures.ts`: `test` / `expect` to import in specs. Fixture `stay`: a fresh hotel for the test (see below),
  retired after it (PUT `status: INACTIVE`) so it leaves search. Option `stayOptions` (`test.use({ stayOptions })`)
  passes `createStayHotel` options, e.g. a price.
- `auth.ts`: `signIn(page, user, path?)` signs in through the Keycloak form and waits for the "Mes réservations"
  link: on a guarded path (`/reservations...`) the app redirects by itself, elsewhere the header's "Se connecter" is
  clicked once the page has rendered. `adminToken(browser)` signs the admin in in a throwaway context and returns
  the Bearer token the app sent to `/api/v1/...` (no realm change, no password grant). Tokens live 5 minutes: get
  one right before using it.
- `admin-api.ts`: `adminApi(token)` (request context on `E2E_API_URL`), `createStayHotel(api, options?)`,
  `retireHotel(api, hotelId)`, `hotelPath(stay)`. `createStayHotel` calls, in order:
  1. `POST /api/v1/admin/hotels` → 201: `E2E Riad <timestamp>`, Marrakech, 4 stars, `wifi`, `breakfast`
  2. `POST /api/v1/admin/hotels/{hotelId}/room-types` → 201: `Chambre Atlas`, capacity 2
  3. `PUT /api/v1/admin/room-types/{id}/inventory` → 204: `total` 1 on each night
  4. `PUT /api/v1/admin/room-types/{id}/rates` → 204: 850.00 MAD (or `priceMad`), refundable, each night

  3 nights starting 30 days ahead (UTC). Every call makes a new hotel; there is no DELETE, so retired `E2E Riad`
  hotels stay in the local database.
- `mailpit.ts`: `waitForEmail({ subjectIncludes, bodyIncludes?, to?, since?, timeoutMs? })` polls Mailpit's search
  and returns the whole message (`Subject`, `To`, `Text`, `HTML`); `listEmails()`, `getEmail(id)`. The mailbox is
  shared: match on something unique to the test (its `stay.hotelName`, which the API puts in every subject), not on
  time. `since` is only a coarse filter (widened by 30 s for clock skew). The guest's address is taken to be
  `E2E_GUEST_USER` (true for the demo realm).
- `ui.ts`: `searchFromHome` (city select + PrimeNG range date picker), `filterPrice`, `revealHotel` /
  `revealReservation` (click "load more" until a card shows, waiting for each page), `reservationsSection` /
  `reservationCard` / `loadWholeSection` (My reservations; a section only counts as loaded on a count or its empty
  text, never on a failure), `countdown` and `payWithTestCard` (hold page), `loosePattern` (text with Intl
  no-break spaces).

## Timing and app behaviour the specs allow for

- The hotel page (`/hotels/{id}?checkIn=..`) reads Postgres: usable as soon as `createStayHotel` returns.
- Search reads Elasticsearch, fed by outbox → Kafka → indexer: the new hotel showed up about 0.7 s after
  `createStayHotel` returned. `book` reloads the results until it appears.
- Search is sorted by price. `book` gives its hotel a nightly price of 100–499 MAD (varies per run), below the
  cheapest seed room in Marrakech (720 MAD a night: `SeedCatalog`'s "Chambre Twin" 600 × 3-star factor 1.00 ×
  Marrakech factor 1.20; weekend nights +20 %) and below the other test hotels (850 MAD, retired after their test),
  and sets both price filters to that price. The search index applies both bounds before paging (the minimum
  against each stay month's dearest rate) and the API checks them exactly; if a page still comes back empty with
  `hasMore: true`, the search page says so and offers "load more" instead of "Aucun hôtel".
- The API caches hotel pages for 30 s with no invalidation: right after a hold or an expiry a reload can still show
  the old availability. `sold-out` and `expired` reload until the page agrees (up to 60 s / 45 s).
- The hold page never shows 00:00: when the countdown ends, the held layout is replaced by the expired state.
  Focus moves to the expired heading only if it was in the payment form, so `expired` clicks the card field first.
- Default test timeout 60 s; `expired` sets 180 s (1-minute hold, expiry job every 5 s, email sender every 5 s).
- Artifacts: `e2e/results/` (video per test; trace and screenshot for failed tests only) and `e2e/report/`, both
  git-ignored.

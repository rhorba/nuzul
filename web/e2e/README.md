# Browser E2E tests (Playwright)

The specs drive Chromium through the real stack: the production web image (nginx), the API, Keycloak, Postgres,
Kafka, Elasticsearch and Mailpit. They are not part of `ng test` (Vitest runs `src/**/*.spec.ts` only); spec files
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
| web image `nuzul-web:e2e` | network `nuzul-e2e` only | `WEB_API_BASE_URL=/api`, issuer `http://localhost:8180/realms/nuzul`, client `nuzul-web` |
| API jar | http://localhost:8080 | `APP_HOLD_MINUTES=1`, `APP_EXPIRY_INTERVAL=PT5S`, `APP_CORS_ORIGIN=E2E_BASE_URL` |

Why a proxy: the API sends no CORS headers (`app.cors-origin` is not wired to a CORS config), so the SPA can only
reach it on its own origin, as behind the production ingress. The SPA must be on port 4200: it is the only
redirect URI of the `nuzul-web` Keycloak client.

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

## Helpers (`support/`)

- `fixtures.ts`: `test` / `expect` to import in specs. Fixture `stay`: a fresh hotel for the test (see below).
- `auth.ts`: `signIn(page, user, path?)` signs in through the Keycloak form and waits for the "Mes réservations"
  link. `adminToken(browser)` signs the admin in in a throwaway context and returns the Bearer token the app sent
  to `/api/v1/...` (no realm change, no password grant). Tokens live 5 minutes: get one right before using it.
- `admin-api.ts`: `adminApi(token)` (request context on `E2E_API_URL`), `createStayHotel(api, options?)`,
  `hotelPath(stay)`. `createStayHotel` calls, in order:
  1. `POST /api/v1/admin/hotels` → 201: `E2E Riad <timestamp>`, Marrakech, 4 stars, `wifi`, `breakfast`
  2. `POST /api/v1/admin/hotels/{hotelId}/room-types` → 201: `Chambre Atlas`, capacity 2
  3. `PUT /api/v1/admin/room-types/{id}/inventory` → 204: `total` 1 on each night
  4. `PUT /api/v1/admin/room-types/{id}/rates` → 204: 850.00 MAD, refundable, each night

  3 nights starting 30 days ahead (UTC). Every call makes a new hotel; nothing is deleted
  (the admin API has no DELETE), so `E2E Riad` hotels pile up in the local database.
- `mailpit.ts`: `waitForEmail({ subjectIncludes, bodyIncludes?, to?, since?, timeoutMs? })` polls Mailpit's search
  and returns the whole message (`Subject`, `To`, `Text`, `HTML`); `listEmails()`, `getEmail(id)`. The mailbox is
  shared: match on something unique to the test (its `stay.hotelName` via `bodyIncludes`), not on time. `since` is
  only a coarse filter (widened by 30 s for clock skew).

## Timing

- The hotel page (`/hotels/{id}?checkIn=..`) reads Postgres: usable as soon as `createStayHotel` returns.
- Search reads Elasticsearch, fed by outbox → Kafka → indexer: the new hotel showed up in
  `GET /api/v1/search?city=Marrakech` about 0.7 s after `createStayHotel` returned. Poll, never sleep. Marrakech
  holds every earlier `E2E Riad`, so a search spec should narrow results (or look past the first page).
- Default test timeout 60 s. A spec that waits out a hold calls `test.setTimeout(...)` (a 1-minute hold, expired by
  a job every 5 s, plus the page's own refresh).
- Artifacts: `e2e/results/` (video per test; trace and screenshot for failed tests only) and `e2e/report/`, both git-ignored.

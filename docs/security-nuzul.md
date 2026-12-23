# Security Baseline: Nuzul

Owner: Security Engineer · Status: DRAFT

## 1. Threat model (5 minutes)
Assets: guest PII (name, email), reservation integrity, hotel-admin control of inventory and prices.
Attackers: anonymous scrapers, a guest tampering with other guests' bookings, a hotel admin editing another hotel.

## 2. STRIDE (top risks)
| Threat | Example | Control |
|---|---|---|
| Spoofing | Forged JWT | Keycloak RS256; the API checks `iss`, `aud` and expiry; JWKS cached |
| Tampering | Changing the price in the request | The price is never accepted from the client; computed server-side from `rate` |
| Repudiation | "I never cancelled" | An audit log of reservation state changes with `sub`, IP and traceId |
| Info disclosure | IDOR on `/reservations/{id}` | Ownership check in the query (`AND guest_sub = :sub`); 404, not 403 |
| DoS | Hold-spamming to block inventory | At most 5 active holds per guest, enforced exactly in the hold transaction (per-guest advisory lock + count) → 429 `TOO_MANY_ACTIVE_HOLDS`; 30 POST/min per guest (Bucket4j on Redis, keyed by JWT `sub`) → 429 `RATE_LIMITED` + `Retry-After`; the limiter fails open if Redis is down, so the cap and the 10-min hold expiry remain the backstop |
| Elevation | A hotel admin edits another hotel | `hotel.owner_sub = jwt.sub` in every admin query; tested |

## 3. Authentication
Keycloak 26 realm `nuzul`. The SPA uses the code flow with PKCE, with tokens in memory (no localStorage). Access tokens live 5 min, refresh tokens rotate.
*As built (story 4.1):* no token ever reaches `localStorage` or `sessionStorage`; only the PKCE verifier, state and
nonce cross the redirect in `sessionStorage` and are removed when read back. The SPA renews through a `prompt=none`
iframe instead of refresh tokens (ADR-5), so it holds no refresh token at all. The library's debug log is off (it prints
the token response). The interceptor attaches the token only to the configured API origin and path (URL-parsed, no prefix
match). The post-login return path must start with one `/` (no `//`, `/\`, control characters).
Roles: `GUEST`, `HOTEL_ADMIN`, `PLATFORM_ADMIN`.

## 4. Authorisation
Role checks with `@PreAuthorize` at the controller, plus **data scope in SQL** at the repository. A role claim is never enough on its own.

| Role | Routes | Scope |
|---|---|---|
| anonymous | `GET`/`HEAD /api/v1/search` (story 3.3) | public data only: active hotels, prices, availability yes/no; every parameter bounded (check-in in [today, today + 180 d), ≤ 30 nights, guests ≤ 30 (story 4.3), rooms ≤ 9, size ≤ 50, ≤ 10 amenities, no control characters, 10 000-result window), every invalid value a 400 even on the degraded path; not rate-limited in the app yet (ingress, Sprint 6) |
| anonymous | `GET`/`HEAD /api/v1/hotels/{id}` (story 4.3, one path segment only) | one ACTIVE hotel (inactive or unknown → 404 `HOTEL_NOT_FOUND`), its room types, availability and prices for the stay; same stay bounds as search plus guests 1–30; cached 30 s in Redis (fail-open, never authoritative) |
| anonymous | `GET`/`HEAD /api/v1/cities` (story 4.2) | distinct city names of active hotels only (no other hotel data), at most 500, `Cache-Control: public, max-age=300` |
| `GUEST` | `/api/v1/reservations/**` | own reservations (`guest_sub = jwt.sub`); `GET /reservations/{id}` (story 4.4) returns another guest's id and an unknown id alike as 404, and the app shows a malformed id (400) as not found too; `GET /reservations` (story 4.5) lists only `guest_sub = jwt.sub` rows, with `scope`, `page` and `size` (1–50) validated (400 `VALIDATION_FAILED`); `POST /reservations/{id}/cancel` from the web app keeps the 404 for another guest's id |
| `HOTEL_ADMIN` | `/api/v1/admin/hotels/**`, `/api/v1/admin/room-types/**` (hotels, room types, inventory, rates) | own hotels (`hotel.owner_sub = jwt.sub`), others 404 |
| `PLATFORM_ADMIN` | `/api/v1/admin/search/**` (reindex, story 3.2) | platform-wide; no data returned beyond index name and counts |
| anonymous, in-cluster only | `GET /actuator/prometheus` (story 6.3), `/actuator/health/**` | never routed by the Ingress; the NetworkPolicy admits only the ingress controller's and (prod) `monitoring` namespaces. Metrics carry no PII: tags are outcome, operation, source, URI template, status |

Admin routes are guarded twice: a request matcher in `SecurityConfig` and `@PreAuthorize` on the controller; the two must agree.

## 5. Data protection
TLS everywhere (Traefik + Let's Encrypt). PII stays in Postgres only, never in ES or logs (Logback masking for email).
*As built (story 6.3):* JDBC spans carry the SQL text without bind values; traces and logs (Tempo, Loki) are in-cluster
only, and Grafana's login comes from a Secret, never the chart default.
*As built (story 3.4, ADR-9):* guest emails leave Postgres only in the SMTP message itself. Kafka events and
`email_outbox` hold ids only; the sender reads name and address from `reservation` at send time. `last_error`, DLT
records and `EmailDeliveryException` keep exception class names only. The records that carry guest data mask them in
`toString`. Metric tags are kind and outcome only. As a last line of defence, `logback-spring.xml` masks any email
address in log messages and stack traces (plain-text logs; JSON logging would need its own masking).
*As built (story 4.4), demo payment:* the hold page accepts only the listed test card numbers and sends
`tok_demo_<last4>` as the payment token; the card number never leaves the browser (no request carries it, the input
has `autocomplete="off"` so browsers do not offer saved real cards). The `Idempotency-Key` for a hold lives in
`sessionStorage` for at most 9 minutes per attempt (room type, stay, rooms) and holds no personal data.
S3 bucket is private; reads go through CloudFront with OAC, writes through 5-minute presigned PUTs limited to `image/jpeg|png|webp` and 5 MB.
*As built (story 5.3):*
- The presigned PUT signs the exact Content-Type and Content-Length and names only an `uploads/` key.
- On confirm the API HEADs the upload, checks its type and size against what was signed, then copies it to a
  server-generated `hotels/` key. No presigned URL can overwrite a live photo, and a replayed PUT only lands in
  `uploads/`, which expires after a day.
- Only `hotels/*` is readable, by the distribution alone. Every response carries `nosniff`, so an upload is never
  run as script or HTML, and the photo origin is not the SPA's.
- The SPA never sends its bearer token to S3: the interceptor matches the API origin and path only. A unit test and
  the e2e test check this.
- CSP gains exactly two origins: `img-src` gets the CDN (`WEB_PHOTO_ORIGIN`), `connect-src` gets the bucket
  (`WEB_UPLOAD_ORIGIN`). Both are validated at container start.
- The API's IAM user may Put, Get and Delete on `uploads/*` and `hotels/*`, plus ListBucket (404s), and nothing
  else. It cannot reach the backups, and the backup user cannot reach the photos.

## 6. Requirements for the dev team
- Validate all input with Bean Validation; errors as `problem+json` with no stack traces.
- No CORS (corrected in story 4.6): the SPA calls the API on its own origin (`/api` behind the ingress, the
  `ng serve` proxy in dev, the e2e proxy in tests), so the API sends no `Access-Control-*` headers and browsers refuse
  calls from any other origin. A second origin later means a CORS config listing that exact origin, never `*`. The
  unused `APP_CORS_ORIGIN` setting was removed. Headers: CSP, HSTS (when proxied over https), X-Content-Type-Options.
  *As built (story 4.1, web image):* `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'` (PrimeNG
  injects styles); `connect-src`/`form-action` add the Keycloak origin, `frame-src 'self'` + Keycloak (silent renew comes
  back to our own page), `frame-ancestors 'self'`, `object-src 'none'`, `base-uri 'self'`; plus `X-Frame-Options
  SAMEORIGIN`, `nosniff`, `Referrer-Policy`. Origins come from `WEB_*` at container start; hostile values stop the
  container (`web/nginx/test-config.sh`, run in CI). The build has no inline script (critical-CSS inlining off). The
  access log keeps the path only: OIDC callbacks carry the one-time code in the query.
- Dependencies: Dependabot plus Trivy (image and fs) in CI; fail on CRITICAL.
- Secrets live only in k8s Secrets and GitHub Actions secrets; `.env.example` holds placeholders.
- Tests: an IDOR test per resource, a cross-hotel admin test, a rate-limit test.

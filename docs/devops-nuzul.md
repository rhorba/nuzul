# DevOps / DevSecOps: Nuzul

Owner: DevOps · Status: DRAFT

## CI (GitHub Actions), on every push and PR
1. `api`: `./mvnw verify` (unit + Testcontainers + JaCoCo) → **SonarCloud** scan and quality gate.
2. `web`: `npm ci && npm run lint && npm test && npm run build`.
3. Build images (Jib for api, multi-stage nginx for web, `deploy/postgres` for Postgres 16 + pg_partman) → **Trivy** scan (fail on CRITICAL) → push to GHCR on `main`.
4. `helm lint` + `helm template | kubeconform`.
   *As built (story 6.1):* job `deploy` runs `deploy/validate.sh` (helm 3.22.1 and kubeconform 0.8.0, downloaded with
   pinned SHA-256): `helm lint --strict` and `helm template | kubeconform -strict` (Kubernetes 1.31) for the default
   and prod values, then `deploy/platform` and `deploy/argocd` against the operators' CRD schemas (datreeio catalog);
   then Trivy `config` on `deploy/` (HIGH+ fails; accepted LOW/MEDIUM listed in `deploy/README.md`).
5. `terraform fmt -check && terraform validate` for `infra/terraform/aws`.
6. E2E job (on `main` only): compose up → Playwright → upload trace and video.
   *As built (story 4.6):* job `e2e`, after `api` and `web`, pushes to `main` only, 30-minute limit:
   `docker compose up -d --wait` → `npm ci` + Playwright Chromium → `web/e2e/stack-up.sh` (web image built from
   `web/Dockerfile` behind a same-origin nginx proxy on 127.0.0.1:4200; API jar with `APP_HOLD_MINUTES=1`,
   `APP_EXPIRY_INTERVAL=PT5S`) → `npm run e2e` (one retry) → artifact `e2e-report` (HTML report, video per test,
   trace on failure; 7 days) → stack down. Videos and traces contain the demo users' sign-in: demo credentials only.

### Local Postgres image switch (Sprint 1)
Compose now builds `deploy/postgres` (Debian/glibc), replacing `postgres:16-alpine` (musl). Collation rules differ, so
reset the volume once: `docker compose down -v && docker compose up -d`.

## CD
On `main` with green CI: bump the image tag in `deploy/helm/nuzul/values-prod.yaml`. Argo CD (already on the owner's k3s)
syncs the release. A manual approval environment is required for prod.
*As built (story 6.1):* `deploy/argocd/root.yaml` (app of apps) → operators (wave -2, automated, no prune) →
`nuzul-platform` (wave -1, manual, no prune) → `nuzul` (wave 0, chart + `values-prod.yaml`, manual sync = the prod
approval). Not applied to a cluster yet; first-sync steps in `deploy/README.md`.

**Post-deploy steps.** After the first deploy that adds `maxPriceByMonth` (search minPrice fix), run
`POST /api/v1/admin/search/reindex` once (PLATFORM_ADMIN): the app upgrades the live mapping itself, but documents
indexed before have no max prices and stay unfiltered by minPrice until rebuilt (database doc §5).

## Runtime (k3s on OCI free tier, ARM64)
| Component | How | Memory budget |
|---|---|---|
| nuzul-api ×2 | Helm Deployment, HPA 2–4, readiness on `/actuator/health/readiness` | 2 × 1 GiB (request 768 Mi; story 6.4) |
| nuzul-web | nginx Deployment | 32 MB |
| Postgres 16 | CloudNativePG, 1 instance, nightly backup to S3. Needs a pg_partman-enabled operand image and `shared_preload_libraries: [pg_partman_bgw]` (see database doc §2.1). | 512 MB |
| Redis 7 | Bitnami chart, standalone | 128 MB |
| Elasticsearch 9 | ECK, 1 node, heap 512 MB | 1.25 GB |
| Kafka | Strimzi KRaft, 1 broker | 768 MB |
| Keycloak | Helm, `start --optimized` | 768 MB |
| Observability | kube-prometheus-stack (slim) + Loki + Tempo | ~1.2 GB |
Total is about 5.5 GB, inside the 24 GB free-tier Ampere allowance shared with existing workloads.

*As built (story 6.1), changes from the table:* Redis is a plain Deployment (`deploy/platform/redis.yaml`, no
persistence) and Keycloak runs from the official Keycloak Operator 26.8.2: Bitnami withdrew its free public images
in 2025. Keycloak runs `start` (stock image), not `start --optimized` (needs a custom image). Elasticsearch is 9.4.8,
as in compose. Kafka is 4.3.2, the newest Strimzi 1.3.1 supports (compose: 4.4.0). CloudNativePG runs the
`nuzul-postgres` image as uid 999 with the pg_partman bgw settings in the Cluster spec, and holds Keycloak's database
too. Operator versions: CloudNativePG 0.29.2 (1.30.2), ECK 3.5.0, Strimzi 1.3.1.

*As built (story 6.3):* observability is four Argo CD apps in namespace `monitoring` (`deploy/argocd/apps/monitoring.yaml`,
wave -2): kube-prometheus-stack 94.2.0 (k3s control-plane targets off, 7 d / 4 GB retention, Grafana login from the
Secret `grafana-admin`, not on the Ingress), Loki 7.7.0 single binary (7 d), Tempo 3.2.1 (grafana-community, 72 h) and
Alloy 1.16.0 as one Deployment (pod logs of namespace `nuzul` through the Kubernetes API, no hostPath; OTLP/HTTP
receiver for the API's traces). Memory requests ≈ 1.2 GB, as budgeted. The chart adds a ServiceMonitor, the
PrometheusRule and the dashboard ConfigMap behind `monitoring.enabled` (on in prod), and opens the API's NetworkPolicy
to `monitoring`. CI's `deploy` job runs `promtool check rules` and `promtool test rules` (Prometheus 3.16.0, pinned sha256).

*As built (story 6.2):* the nightly backup goes through the Barman Cloud plugin 0.9.0 (v0.16.0, needs cert-manager
v1.21.3, wave -3) with continuous WAL archiving, 30-day recovery window. It ships switched off until the bucket
exists (`deploy/README.md`, "Backups").

### Time-zone data (tzdata ≥ 2026c)
"Today" for business rules is computed in `app.time-zone` (Africa/Casablanca) from the JVM's own tzdata. Morocco has
been on GMT all year since 2026-09-20 (IANA tzdata 2026c); a JVM with older data still applies UTC+1, so dates
computed between 23:00 and midnight would be one day ahead. The api image uses the floating
`eclipse-temurin:21-jre-ubi10-minimal`
tag, so every build picks up the current JDK patch and its tzdata; CI's Temurin 21 is current too. At startup the
api logs its tzdata version, and `TzdataCheck` logs a WARN (it never fails startup) when Casablanca is not +00:00 in
December 2026: on a developer machine, update the JDK; on an image, rebuild it. Tests never depend on tzdata: they
use fixed offsets.

### Measured in Sprint 0 (2026-11-17, `docker stats`, compose, idle after warm-up, no seed data)
| Component | Measured | Budget | Verdict |
|---|---|---|---|
| nuzul-api (Jib image, skeleton) | 389 MB | 512 MB | Superseded by the story 6.4 measurement below |
| nuzul-web (nginx) | 8 MB | 32 MB | OK |
| Postgres 16 | 48 MB | 512 MB | OK (empty DB) |
| Redis 7 | 4 MB | 128 MB | OK |
| Elasticsearch 9 (heap 512 MB) | 1,044 MB | 1 GB | **Tight** → budget 1.25 GB |
| Kafka 4.4 KRaft (heap ≤ 512 MB) | 433 MB | 768 MB | OK |
| Keycloak 26 (`start-dev`) | 768 MB | 512 MB | **Over** → budget 768 MB; prod `start --optimized` + `-XX:MaxRAMPercentage` |

*Re-measured in story 6.4 (2026-12-15, full v1 API, production image and JVM flags, `docker stats`):* ~726 MiB
idle after warm-up and **812 MiB peak** under the k6 read ramp. 512 Mi OOM-killed the pod on the first spike, so the
budget is now **1 GiB limit, 768 Mi request, `-XX:MaxRAMPercentage=50`** per replica: +1 GiB for 2 replicas, still
inside the allowance. Details: `docs/load-test-nuzul.md`.

Measured app stack: 2 × 389 + 8 + 48 + 4 + 1,044 + 433 + 768 ≈ **3.1 GB**. With observability (~1.2 GB, unmeasured)
and the revised ES/Keycloak budgets the plan is **≈ 6 GB**, still well inside the 24 GB allowance. **k3s budget confirmed.**

## AWS (Terraform, `infra/terraform/aws`)
*As built (story 6.2, scope A + comprehensive hardening; applied nowhere yet, CI-validated only):*

- `infra/terraform/bootstrap` (local state): state bucket `nuzul-tfstate-<suffix>` with its own KMS key.
- `infra/terraform/aws` (S3 backend, **native lockfile `use_lockfile`, no DynamoDB table**: Terraform ≥ 1.10):
  - Backups bucket `nuzul-pg-backups-<suffix>` (eu-west-3): private, versioned, SSE-KMS with a customer-managed key,
    TLS-only, non-current versions expire after 7 days. Barman owns the 30-day retention.
  - Cross-region replica `nuzul-pg-backups-replica-<suffix>` (eu-west-1, own KMS key). Delete markers are not
    replicated; objects expire after 45 days.
  - IAM: replication role; user `nuzul-pg-backup` (k3s is off-AWS, so no IRSA), whose group policy allows only the
    `nuzul-pg/` prefix and the primary key, with the access key created outside Terraform; GitHub OIDC provider and
    read-only role `nuzul-tf-plan` for `rhorba/nuzul` (main + PRs).
- CI job `terraform`: fmt, validate, `terraform test` (mock providers, no account), tflint, Checkov; `plan` runs only
  once `vars.AWS_PLAN_ROLE_ARN` is set.
- About $1/month: two KMS keys plus a few GB.

*As built, story 5.3 (hotel photos), `photos.tf` in the same `aws` root:*
- Bucket `nuzul-photos-<suffix>`: private (all public access blocked, ACLs off), TLS-only, versioned, SSE-S3. Not KMS,
  because everything under `hotels/` is public through the CDN anyway. Lifecycle: `uploads/` expires after 1 day
  (unconfirmed presigned uploads), deleted `hotels/` versions after 7 days, unfinished multipart uploads after
  1 day. The planned move to IA after 90 days was dropped: most photos are under IA's 128 KB minimum, and CDN misses
  would pay retrieval fees.
- CORS: `PUT` only, allowed header `content-type`, origins from `var.web_origins` (https only, no wildcard).
- CloudFront (PriceClass_100, HTTP/2+3, default `*.cloudfront.net` certificate) reads the bucket through OAC
  (SigV4, always signed). The bucket policy grants `s3:GetObject` on `hotels/*` only, to this distribution only
  (`AWS:SourceArn`), so `uploads/` is never served. Managed cache policy CachingOptimized is safe because photo keys
  are never overwritten. The response headers policy sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  HSTS and the referrer policy.
- IAM user `nuzul-photos-api` (k3s is off-AWS, like the backup user), through its group:
  - `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `uploads/*` and `hotels/*` only.
  - `s3:ListBucket` on the bucket, so that a missing upload answers 404 (`PHOTO_NOT_UPLOADED`) instead of 403. It
    lists names only, which are public anyway.
  - The access key is created outside Terraform into Secret `nuzul-photos-s3` (deploy/README).
- The plan role also reads the photo bucket's configuration and the CloudFront resources, never object contents.
- Outputs `photos_bucket`, `photos_cdn_base_url`, `photos_upload_origin` and `photos_api_user` go into the Helm
  values: API `S3_BUCKET`, `CDN_BASE_URL`, `S3_ENDPOINT: ""` (virtual-hosted URLs); web `WEB_PHOTO_ORIGIN`,
  `WEB_UPLOAD_ORIGIN`.
- Offline tests (`terraform test`) assert that only the CDN reads, only `hotels/*` is served, the API user is scoped
  to its two prefixes, CORS comes from the SPA only, and nosniff is set.
- Cost: a few cents a month at portfolio traffic (the CloudFront free tier covers 1 TB out).

*Local stand-in (compose):* MinIO from `cgr.dev/chainguard/minio`, pinned by digest. The official community images
(`minio/minio`, `quay.io/minio`) stopped serving pulls in late 2025, and Chainguard's free tier publishes `:latest`
only. Testcontainers pins the same digest. Bucket setup (anonymous GET standing in for CloudFront, the `uploads/`
expiry) runs inside the MinIO service, so `docker compose up --wait` passes.

## Environment variables (CTS rule 10 — values needed before EXECUTE)
```
DB_URL, DB_USER, DB_PASSWORD
REDIS_URL
ES_URL, ES_USER, ES_PASSWORD
KAFKA_BOOTSTRAP
OIDC_ISSUER_URI, OIDC_AUDIENCE
S3_BUCKET, S3_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, CDN_BASE_URL
SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM
SONAR_TOKEN (CI secret), GHCR via GITHUB_TOKEN
APP_HOLD_MINUTES=10   (no CORS setting: the SPA reaches the API on its own origin, security doc §6)
WEB_OIDC_ISSUER, WEB_OIDC_CLIENT_ID, WEB_API_BASE_URL   (web image → /config.json + CSP at container start)
WEB_PRIMEUI_LICENSE   (web image, optional → /config.json; publicly readable; not set in the Helm values, which are in git)
```
Prod for the web image: Keycloak on a subdomain of the SPA's site (silent sign-in needs a same-site cookie), and the
prod SPA origin added to the `nuzul-web` client's redirect URIs, web origins and post-logout URIs.
Local dev needs no real values; compose provides all of them. Prod values are needed at Sprint 6 only: **an AWS account and a domain/subdomain**.

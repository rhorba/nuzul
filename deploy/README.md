# deploy/: Nuzul on Kubernetes (k3s)

Story 6.1. Everything here is checked offline in CI (job `deploy`); nothing has been applied to a cluster yet.

| Path | What | Synced by |
|---|---|---|
| `helm/nuzul/` | The API and the web app: Deployments, Services, HPA, PDBs, Ingress, NetworkPolicies, ConfigMaps | Argo CD app `nuzul` (manual) |
| `platform/` | Postgres (CloudNativePG), Elasticsearch (ECK), Kafka (Strimzi), Redis, Keycloak (operator) | Argo CD app `nuzul-platform` (manual) |
| `argocd/` | `root.yaml` (app of apps) and the Applications in `apps/`, operators included | applied once by hand |
| `postgres/`, `keycloak/` | The Postgres image (compose, Testcontainers, GHCR) and the local realm | not in the cluster as is |
| `observability/` | promtool unit tests of the alerts; the local Prometheus and dashboard provisioning (compose `lgtm`) | CI and local |
| `preprod/` | The public demo on the node Mizan already uses: shares its Kafka and Keycloak ([README](preprod/README.md)) | Argo CD, automated |
| `validate.sh` | `helm lint` + `helm template \| kubeconform -strict` with CRD schemas, `promtool` check + test of the alerts | CI and local |

## Install order

0. **cert-manager** (wave -3, automated): v1.21.3, with its CRDs. Required by the Barman Cloud plugin.
1. **Operators** (wave -2, automated): CloudNativePG 0.29.2, Barman Cloud plugin 0.9.0 (v0.16.0), ECK 3.5.0,
   Strimzi 1.3.1, Keycloak Operator 26.8.2. **Monitoring** in the same wave (story 6.3, namespace `monitoring`):
   kube-prometheus-stack 94.2.0, Loki 7.7.0, Tempo 3.2.1, Alloy 1.16.0. Their CRDs (ServiceMonitor, PrometheusRule)
   must exist before the app: `values-prod.yaml` turns `monitoring.enabled` on.
2. **Platform** (wave -1, manual sync, no prune: a file removed from git never deletes a database).
3. **App** (wave 0, manual sync: the prod approval of the devops doc). CD bumps the image tags in
   `helm/nuzul/values-prod.yaml`; the release then shows OutOfSync until someone syncs it.

Waves order Applications only if Argo CD assesses their health. Add to `argocd-cm`:

```yaml
data:
  resource.customizations.health.argoproj.io_Application: |
    hs = {}
    hs.status = "Progressing"
    hs.message = ""
    if obj.status ~= nil and obj.status.health ~= nil then
      hs.status = obj.status.health.status
      if obj.status.health.message ~= nil then hs.message = obj.status.health.message end
    end
    return hs
```

Without it, sync the operators, then the platform, then the app, by hand.

## Before the first sync

**Grafana admin** (story 6.3): Grafana will not start without it, and the chart's default password is never used.

```bash
kubectl create namespace monitoring
kubectl -n monitoring create secret generic grafana-admin \
  --from-literal=admin-user=admin --from-literal=admin-password="$(openssl rand -base64 24)"
# Grafana is not on the Ingress:
kubectl -n monitoring port-forward svc/kube-prometheus-stack-grafana 3000:80
```

Dashboard "Nuzul API" loads by itself (ConfigMap `nuzul-dashboards`); Loki and Tempo are linked both ways by trace id.
Alertmanager has no receiver yet: alerts show in Grafana and the Alertmanager UI only.

- **Domain**: replace `nuzul.example` (SPA) and `auth.nuzul.example` (Keycloak, same site: silent sign-in needs it)
  in `helm/nuzul/values-prod.yaml` and `platform/keycloak.yaml`.
- **ClusterIssuer** `letsencrypt-prod` (both Ingresses use it); cert-manager itself comes from wave -3. k3s ships Traefik.
- **Secrets** in namespace `nuzul`, created by hand (never committed):
  ```sh
  kubectl -n nuzul create secret generic keycloak-db --type=kubernetes.io/basic-auth \
    --from-literal=username=keycloak --from-literal=password="$(openssl rand -base64 24)"
  kubectl -n nuzul create secret generic nuzul-smtp \
    --from-literal=username=... --from-literal=password=...   # optional until mail is sent
  # Story 5.3: key of the IAM user nuzul-photos-api (infra/terraform/aws output photos_api_user)
  aws iam create-access-key --user-name nuzul-photos-api   # copy AccessKeyId and SecretAccessKey below
  kubectl -n nuzul create secret generic nuzul-photos-s3 \
    --from-literal=access-key-id=... --from-literal=secret-access-key=...
  ```
  Then set `S3_BUCKET`, `CDN_BASE_URL` (API) and `WEB_PHOTO_ORIGIN`, `WEB_UPLOAD_ORIGIN` (web) in
  `helm/nuzul/values-prod.yaml` from the Terraform outputs `photos_bucket`, `photos_cdn_base_url` and
  `photos_upload_origin`.
  The operators create the rest: `nuzul-pg-app` (CloudNativePG) and `nuzul-es-elastic-user` (ECK).
- **Production realm**: `keycloak/realm-nuzul.json` is the local realm (demo users, localhost URIs). Import a
  production realm (KeycloakRealmImport, or the admin console) with the prod SPA origin in the `nuzul-web` client's
  redirect URIs, web origins and post-logout URIs, and no demo users.
- **Images**: `ghcr.io/rhorba/nuzul-{api,web,postgres}` are public, amd64 + arm64; no pull secret is needed.
- **After the first deploy**: `POST /api/v1/admin/search/reindex` (devops doc, "Post-deploy steps").

## Shared with Hdra

Hdra (`../hdra/deploy`, namespace `hdra`) runs on the same node and uses this platform rather than its own:
Redis on DB index 1 (`platform/redis.yaml` admits the `hdra` API pods; Redis has no password, so that NetworkPolicy
is the only gate), Kafka on its own topic `hdra.chat.messages` (the plain listener is open in-cluster), and Keycloak
through its public URL, with a realm `hdra` imported by hand like the production `nuzul` realm. Sync this repository's
platform before Hdra's. Deleting or renaming these objects breaks Hdra too.

The monitoring stack is shared as well (Hdra story 6.3): Prometheus finds Hdra's ServiceMonitor, Grafana its dashboard
"Hdra API", Alloy tails the pods of namespace `hdra` into Loki and forwards its traces to Tempo. In Loki, tell the two
apart by the `namespace` label.

## Checks

```sh
bash deploy/validate.sh        # needs helm and kubeconform on PATH (or HELM=..., KUBECONFORM=...)
trivy config --skip-dirs deploy/postgres --severity HIGH,CRITICAL deploy
```

Trivy findings accepted on purpose (LOW/MEDIUM, not gated):

| Check | Why it stays |
|---|---|
| KSV-0011 no CPU limit | Requests only: a CPU limit throttles the JVM during start and GC; memory is limited |
| KSV-0020/0021 uid/gid ≤ 10000 | Fixed by the images (Jib 1000, nginx-unprivileged 101, redis 999) |
| KSV-01010 "sensitive" ConfigMap keys | `MAIL_FROM` and `SMTP_PORT` are not secrets; secrets are `secretKeyRef` only |
| KSV-0110 default namespace | The namespace comes from the Argo CD destination (`nuzul`) |
| KSV-0125 untrusted registry | GHCR is the project's own registry |

`deploy/postgres/Dockerfile` has no `USER` (DS-0002, HIGH): the official postgres entrypoint starts as root and
drops to `postgres`; under CloudNativePG it runs as uid 999 from the start. It is outside the gated scan.

## Backups (story 6.2)

`platform/postgres-backup.yaml`: continuous WAL archiving plus a nightly base backup (02:00 UTC) of `nuzul-pg` to
S3 through the Barman Cloud plugin. Barman keeps a 30-day recovery window. The bucket, its eu-west-1 replica, the KMS
keys and the IAM user come from `infra/terraform` (see its README).

**Shipped switched off**: with archiving on and no bucket, WAL would pile up until the 10Gi volume fills. To switch on:

1. `terraform apply` in `infra/terraform/aws`. Paste the output `backup_destination_path` into the ObjectStore's
   `destinationPath`.
2. Create the access key outside Terraform (so it never lands in the state) and the Secret:
   ```sh
   aws iam create-access-key --user-name nuzul-pg-backup   # once; store the key in your password manager
   kubectl -n nuzul create secret generic pg-backup-s3 \
     --from-literal=ACCESS_KEY_ID=... --from-literal=ACCESS_SECRET_KEY=... --from-literal=AWS_REGION=eu-west-3
   ```
3. `platform/postgres.yaml`: `plugins[barman-cloud.cloudnative-pg.io].enabled: true`; `postgres-backup.yaml`:
   `suspend: false`. Commit, sync the platform app.
4. Check: `kubectl -n nuzul get cluster nuzul-pg -o jsonpath='{.status.conditions[?(@.type=="ContinuousArchiving")].status}'`
   prints `True`; take a first backup at once with
   `kubectl cnpg backup -n nuzul nuzul-pg --method=plugin --plugin-name=barman-cloud.cloudnative-pg.io`.

**Restore drill** (system design §"Failure modes": a backup is only real once restored). Quarterly, and after any
change to this setup:

1. Apply a second Cluster `nuzul-pg-restore` in a scratch namespace with `bootstrap.recovery.source: origin` and an
   `externalClusters` entry `origin` using `plugin: {name: barman-cloud.cloudnative-pg.io, parameters:
   {barmanObjectName: nuzul-pg-s3, serverName: nuzul-pg}}`. Add `recoveryTarget.targetTime` for a point in time.
2. When it is ready, compare `SELECT count(*), max(created_at) FROM reservation` with production, and check that
   `SELECT count(*) FROM room_inventory WHERE reserved > total` is 0 (database doc §3, `inventory_no_oversell`).
3. Record the date, backup id, time to ready and row counts in `.logs/activity.md`, then delete the namespace.
4. Region loss: the same, pointing `destinationPath` at `s3://nuzul-pg-backups-replica-<suffix>/nuzul-pg` with
   `AWS_REGION=eu-west-1` (the backup user cannot read the replica by design: use an admin's temporary credentials).

## Not yet (later stories)

- An Alertmanager receiver (email or chat) for the four alerts.
- Keycloak `start --optimized` needs a custom pre-built image; the stock image runs `start`.

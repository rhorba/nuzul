# deploy/: Nuzul on Kubernetes (k3s)

Story 6.1. Everything here is checked offline in CI (job `deploy`); nothing has been applied to a cluster yet.

| Path | What | Synced by |
|---|---|---|
| `helm/nuzul/` | The API and the web app: Deployments, Services, HPA, PDBs, Ingress, NetworkPolicies, ConfigMaps | Argo CD app `nuzul` (manual) |
| `platform/` | Postgres (CloudNativePG), Elasticsearch (ECK), Kafka (Strimzi), Redis, Keycloak (operator) | Argo CD app `nuzul-platform` (manual) |
| `argocd/` | `root.yaml` (app of apps) and the Applications in `apps/`, operators included | applied once by hand |
| `postgres/`, `keycloak/` | The Postgres image (compose, Testcontainers, GHCR) and the local realm | not in the cluster as is |
| `validate.sh` | `helm lint` + `helm template \| kubeconform -strict`, CRD schemas for `platform/` and `argocd/` | CI and local |

## Install order

1. **Operators** (wave -2, automated): CloudNativePG 0.29.2, ECK 3.5.0, Strimzi 1.3.1, Keycloak Operator 26.8.2.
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

- **Domain**: replace `nuzul.example` (SPA) and `auth.nuzul.example` (Keycloak, same site: silent sign-in needs it)
  in `helm/nuzul/values-prod.yaml` and `platform/keycloak.yaml`.
- **cert-manager** with a ClusterIssuer `letsencrypt-prod` (both Ingresses use it). k3s ships Traefik.
- **Secrets** in namespace `nuzul`, created by hand (never committed):
  ```sh
  kubectl -n nuzul create secret generic keycloak-db --type=kubernetes.io/basic-auth \
    --from-literal=username=keycloak --from-literal=password="$(openssl rand -base64 24)"
  kubectl -n nuzul create secret generic nuzul-smtp \
    --from-literal=username=... --from-literal=password=...   # optional until mail is sent
  ```
  The operators create the rest: `nuzul-pg-app` (CloudNativePG) and `nuzul-es-elastic-user` (ECK).
- **Production realm**: `keycloak/realm-nuzul.json` is the local realm (demo users, localhost URIs). Import a
  production realm (KeycloakRealmImport, or the admin console) with the prod SPA origin in the `nuzul-web` client's
  redirect URIs, web origins and post-logout URIs, and no demo users.
- **Images**: `ghcr.io/rhorba/nuzul-{api,web,postgres}` are public, amd64 + arm64; no pull secret is needed.
- **After the first deploy**: `POST /api/v1/admin/search/reindex` (devops doc, "Post-deploy steps").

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

## Not yet (later stories)

- Nightly Postgres backup to S3 (Barman Cloud plugin): needs the bucket of story 6.2.
- `/actuator/prometheus`, ServiceMonitors, Grafana, Loki: story 6.3 (also opens the NetworkPolicies to Prometheus).
- Keycloak `start --optimized` needs a custom pre-built image; the stock image runs `start`.

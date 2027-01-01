# deploy/preprod: the public demo, beside Mizan

One small node already runs Mizan (`mizan-v2`, its `deploy/`). Nuzul's full platform (`../platform`, `../argocd`) would
install a second cert-manager and reserve more CPU than the node has once Hdra joins, so the demo shares what Mizan
already runs. `../platform` stays the plan for a cluster of its own.

| | Here |
|---|---|
| Shared with Mizan | Kafka, Keycloak (realm `nuzul`), Traefik, cert-manager, otel-lgtm, Argo CD |
| Nuzul's own (namespace `nuzul`) | PostgreSQL, Elasticsearch, Redis, one API pod, one web pod |
| Off | photo upload (no bucket), emails (no mail server), self-registration, backups |

The demo accounts are shared, so the realm turns off every self-service change (password, profile, second factor):
otherwise one visitor could lock the others out.

If Mizan's Kafka or Keycloak stops, Nuzul is affected too. The extra NetworkPolicies and the sign-in route live in
Mizan's namespaces (`network-policies.yaml`, `auth-route.yaml`) but belong to this repository.

## Install

1. CI on `main` has pushed the images; `values-preprod.yaml` (api, web) and `postgres.yaml` pin that commit SHA.
2. `deploy/preprod/setup.sh`: Secrets and the Keycloak realm. Passwords go to `~/.nuzul/preprod.env`, never to the screen.
3. Apply `argocd/nuzul-preprod.yaml` once. Argo CD then follows `main`.

The API creates the demo hotels at startup (`APP_SEED_ENABLED`), so it must stay at one replica.

## Update

Merge a change of the pinned SHA. Argo CD rolls it out by itself.

## Remove

Delete both Argo CD Applications, then namespace `nuzul`, the three `*-from-nuzul` NetworkPolicies and the
`auth-nuzul` IngressRoute, and the realm `nuzul` in Keycloak. Deleting the Applications alone leaves everything running.

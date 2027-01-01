#!/usr/bin/env bash
# Offline checks of the Kubernetes manifests, the same in CI (job "deploy") and locally (Git Bash or Linux):
#   1. helm lint of deploy/helm/nuzul with the default, production and preprod values
#   2. helm template (every value set) | kubeconform -strict against the Kubernetes schemas
#   3. kubeconform -strict of deploy/platform and deploy/argocd, with the operators' CRD schemas (datreeio catalog)
#   4. kustomize build of deploy/preprod | kubeconform (the public demo next to Mizan)
#   5. promtool: the alert rules of the chart are valid, and their unit tests pass (deploy/observability)
# Needs helm, kubectl, kubeconform and promtool on PATH (or HELM / KUBECTL / KUBECONFORM / PROMTOOL set). No cluster is contacted.
set -euo pipefail

DEPLOY_DIR=$(cd "$(dirname "$0")" && pwd)
CHART="$DEPLOY_DIR/helm/nuzul"
HELM=${HELM:-helm}
KUBECONFORM=${KUBECONFORM:-kubeconform}
PROMTOOL=${PROMTOOL:-promtool}
KUBECTL=${KUBECTL:-kubectl}
# The cluster's version (k3s); also lifts helm's default for older helm binaries, below Chart.kubeVersion
KUBE_VERSION=${KUBE_VERSION:-1.31.0}
CRD_SCHEMAS='https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'

log() { printf '[validate] %s\n' "$*"; }

for values in "" "values-prod.yaml" "values-preprod.yaml"; do
  label=${values:-values.yaml}
  args=()
  [ -n "$values" ] && args=(-f "$CHART/$values")
  log "helm lint ($label)"
  "$HELM" lint --strict "$CHART" "${args[@]}"
  log "helm template ($label) | kubeconform"
  # CRD schemas too: the production values render the ServiceMonitor and PrometheusRule (story 6.3)
  "$HELM" template nuzul "$CHART" --namespace nuzul --kube-version "$KUBE_VERSION" "${args[@]}" \
    | "$KUBECONFORM" -strict -summary -kubernetes-version "$KUBE_VERSION" \
        -schema-location default -schema-location "$CRD_SCHEMAS" -
done

log "kubeconform deploy/platform deploy/argocd deploy/preprod/argocd (with CRD schemas)"
"$KUBECONFORM" -strict -summary -kubernetes-version "$KUBE_VERSION" \
  -schema-location default -schema-location "$CRD_SCHEMAS" \
  "$DEPLOY_DIR/platform" "$DEPLOY_DIR/argocd" "$DEPLOY_DIR/preprod/argocd"

log "kustomize build deploy/preprod | kubeconform"
"$KUBECTL" kustomize --load-restrictor LoadRestrictionsNone "$DEPLOY_DIR/preprod" \
  | "$KUBECONFORM" -strict -summary -kubernetes-version "$KUBE_VERSION" \
      -schema-location default -schema-location "$CRD_SCHEMAS" -

log "promtool check + test rules (alerts)"
"$PROMTOOL" check rules "$CHART/files/alerts.yaml"
"$PROMTOOL" test rules "$DEPLOY_DIR/observability/alerts-test.yaml"

log "all manifests valid"

#!/usr/bin/env bash
# Offline checks of the Kubernetes manifests, the same in CI (job "deploy") and locally (Git Bash or Linux):
#   1. helm lint of deploy/helm/nuzul with the default and the production values
#   2. helm template (both value sets) | kubeconform -strict against the Kubernetes schemas
#   3. kubeconform -strict of deploy/platform and deploy/argocd, with the operators' CRD schemas (datreeio catalog)
# Needs helm and kubeconform on PATH (or HELM / KUBECONFORM set). No cluster is contacted.
set -euo pipefail

DEPLOY_DIR=$(cd "$(dirname "$0")" && pwd)
CHART="$DEPLOY_DIR/helm/nuzul"
HELM=${HELM:-helm}
KUBECONFORM=${KUBECONFORM:-kubeconform}
# The cluster's version (k3s); also lifts helm's default for older helm binaries, below Chart.kubeVersion
KUBE_VERSION=${KUBE_VERSION:-1.31.0}
CRD_SCHEMAS='https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'

log() { printf '[validate] %s\n' "$*"; }

for values in "" "values-prod.yaml"; do
  label=${values:-values.yaml}
  args=()
  [ -n "$values" ] && args=(-f "$CHART/$values")
  log "helm lint ($label)"
  "$HELM" lint --strict "$CHART" "${args[@]}"
  log "helm template ($label) | kubeconform"
  "$HELM" template nuzul "$CHART" --namespace nuzul --kube-version "$KUBE_VERSION" "${args[@]}" \
    | "$KUBECONFORM" -strict -summary -kubernetes-version "$KUBE_VERSION" -
done

log "kubeconform deploy/platform deploy/argocd (with CRD schemas)"
"$KUBECONFORM" -strict -summary -kubernetes-version "$KUBE_VERSION" \
  -schema-location default -schema-location "$CRD_SCHEMAS" \
  "$DEPLOY_DIR/platform" "$DEPLOY_DIR/argocd"

log "all manifests valid"

{{/* Release-scoped name of one component: <release>-api, <release>-web */}}
{{- define "nuzul.name" -}}
{{- printf "%s-%s" .root.Release.Name .component | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Labels every object carries */}}
{{- define "nuzul.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version }}
app.kubernetes.io/part-of: nuzul
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{ include "nuzul.selectorLabels" . }}
{{- end -}}

{{/* Selector labels of one component (immutable once deployed: keep them minimal) */}}
{{- define "nuzul.selectorLabels" -}}
app.kubernetes.io/name: {{ .component }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end -}}

{{/* image reference: repository:tag, tag defaulting to Chart.appVersion */}}
{{- define "nuzul.image" -}}
{{- printf "%s:%s" .image.repository (default .root.Chart.AppVersion .image.tag) -}}
{{- end -}}

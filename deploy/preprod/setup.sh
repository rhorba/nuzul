#!/usr/bin/env bash
# One-time setup of the public demo, over SSH: the Secrets of namespace nuzul, then the nuzul realm in the shared
# Keycloak. Passwords are generated here, kept in ENV_FILE and never printed. Safe to run again: existing passwords
# are reused, and an existing realm is left as it is.
#
#   deploy/preprod/setup.sh            (PREPROD_SSH=user@host for another node, NUZUL_ENV=path for another file)
#
# Optional in ENV_FILE: PRIMEUI_LICENSE, the free Community key (public in the browser; without it PrimeNG shows a badge).
set -euo pipefail
umask 077
cd "$(dirname "$0")"

ENV_FILE=${NUZUL_ENV:-$HOME/.nuzul/preprod.env}
read -r -a REMOTE <<<"${NUZUL_REMOTE:-ssh ${PREPROD_SSH:-ubuntu@144.24.200.83}}"
read -r -a KUBECTL <<<"${NUZUL_KUBECTL:-sudo k3s kubectl}"
mkdir -p "$(dirname "$ENV_FILE")"
touch "$ENV_FILE"

val() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true; }
generated() { [ -n "$(val "$1")" ] || echo "$1=$(openssl rand -hex "$2")" >>"$ENV_FILE"; }
# One quoted string: ssh joins its arguments with spaces and the remote shell splits them again
k() { "${REMOTE[@]}" "$(printf '%q ' "${KUBECTL[@]}" "$@")"; }

# secret <name>: env-file lines on stdin, so no value is ever on a command line
secret() {
  k -n nuzul create secret generic "$1" --from-env-file=/dev/stdin --dry-run=client -o yaml | k apply --server-side -f -
}

generated PG_SUPERUSER_PASSWORD 24
generated PG_APP_PASSWORD 24
generated ES_PASSWORD 24
generated ADMIN_PASSWORD 12
generated GUEST_PASSWORD 6

k apply --server-side -f - <namespace.yaml
secret nuzul-pg-superuser <<<"password=$(val PG_SUPERUSER_PASSWORD)"
secret nuzul-pg-app <<EOF
username=nuzul
password=$(val PG_APP_PASSWORD)
EOF
secret nuzul-es-elastic-user <<<"elastic=$(val ES_PASSWORD)"
# The API needs the Secret to exist; there is no photo bucket here
secret nuzul-photos-s3 <<EOF
access-key-id=unused
secret-access-key=unused
EOF
if [ -n "$(val PRIMEUI_LICENSE)" ]; then
  secret nuzul-primeui <<<"license=$(val PRIMEUI_LICENSE)"
fi

# The realm, through Keycloak's own admin tool inside its pod (its admin password is already in that pod)
# shellcheck disable=SC2016 # expanded in the pod
sed -e "s/__GUEST_PASSWORD__/$(val GUEST_PASSWORD)/" -e "s/__ADMIN_PASSWORD__/$(val ADMIN_PASSWORD)/" \
  realm-nuzul-preprod.json | k -n platform exec -i deploy/keycloak -- sh -c '
  set -eu
  kc="/opt/keycloak/bin/kcadm.sh"; cfg="--config /tmp/kcadm-nuzul"
  trap "rm -f /tmp/kcadm-nuzul" EXIT
  export KC_CLI_PASSWORD="$KC_BOOTSTRAP_ADMIN_PASSWORD" JAVA_OPTS="-Xmx96m"
  $kc config credentials $cfg --server http://localhost:8080 --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" </dev/null >/dev/null 2>&1 \
    || { echo "setup.sh: cannot sign in to Keycloak" >&2; exit 1; }
  if $kc get realms/nuzul $cfg --fields realm </dev/null >/dev/null 2>&1; then
    echo "realm nuzul already exists: unchanged"
  else
    $kc create realms $cfg -f - && echo "realm nuzul created"
  fi'

echo "Done. Demo accounts: guest@nuzul.demo and admin@nuzul.demo; passwords in $ENV_FILE"

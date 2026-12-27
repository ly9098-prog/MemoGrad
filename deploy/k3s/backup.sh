#!/usr/bin/env bash
# Local K3s PostgreSQL + Redis backup; output is private and never printed.
set -euo pipefail
umask 077

namespace=memograd
backup_root=/var/backups/memograd-k3s
(( $# <= 2 )) || { echo 'Usage: backup.sh [namespace [absolute-backup-directory]]' >&2; exit 2; }
if (( $# > 0 )); then namespace="$1"; fi
if (( $# > 1 )); then backup_root="$2"; fi
[[ ${#namespace} -le 63 && "$namespace" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || exit 2
[[ "$backup_root" == /* ]] || { echo 'Backup directory must be absolute' >&2; exit 2; }
command -v k3s >/dev/null
mkdir -p "$backup_root"
target="$(mktemp -d "$backup_root/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")"
# Tool diagnostics may contain connection credentials or database content.
# Report only the fixed operation name below, never raw remote stderr.
kubectl_local() { k3s kubectl --namespace "$namespace" "$@" 2>/dev/null; }
redis_temp=''
stage='PostgreSQL export'
cleanup() {
  local status=$?
  if [[ -n "$redis_temp" ]]; then
    kubectl_local exec deployment/redis -- rm -f -- "$redis_temp" >/dev/null 2>&1 || true
  fi
  if (( status != 0 )); then
    printf 'Database backup failed during %s.\n' "$stage" >&2
  fi
  return "$status"
}
trap cleanup EXIT

kubectl_local exec deployment/postgres -- sh -ec \
  'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > "$target/postgres.dump.partial"
stage='PostgreSQL format check'
# Consume stdin completely before parsing. pg_restore --list exits after the
# TOC; closing a Kubernetes exec stream early can leave its client timing out.
# A private temporary file also lets pg_restore read the entire custom archive.
kubectl_local exec -i deployment/postgres -- sh -ec \
  'input=$(mktemp /tmp/memograd-verify-XXXXXX); trap '\''rm -f -- "$input"'\'' EXIT; cat > "$input"; pg_restore --file=/dev/null "$input"' \
  < "$target/postgres.dump.partial" > /dev/null
mv "$target/postgres.dump.partial" "$target/postgres.dump"

stage='Redis temporary file creation'
redis_candidate="$(kubectl_local exec deployment/redis -- mktemp /tmp/memograd-backup-XXXXXX)"
[[ "$redis_candidate" =~ ^/tmp/memograd-backup-[A-Za-z0-9]+$ ]] || exit 1
# Register ownership only after both mktemp's exit status and its path passed.
redis_temp="$redis_candidate"
stage='Redis export'
kubectl_local exec deployment/redis -- sh -ec \
  'exec redis-cli --user "${REDIS_USERNAME:-default}" -h 127.0.0.1 --rdb "$1"' sh "$redis_temp" >/dev/null
stage='Redis format check'
kubectl_local exec deployment/redis -- redis-check-rdb "$redis_temp" >/dev/null
stage='Redis transfer'
kubectl_local exec deployment/redis -- cat "$redis_temp" > "$target/redis.rdb.partial"
mv "$target/redis.rdb.partial" "$target/redis.rdb"
stage='PostgreSQL role export'
kubectl_local exec deployment/postgres -- sh -ec \
  'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dumpall -U "$POSTGRES_USER" --globals-only' \
  > "$target/postgres-globals.sql.partial"
test -s "$target/postgres-globals.sql.partial"
mv "$target/postgres-globals.sql.partial" "$target/postgres-globals.sql"
stage='completion marker publication'
printf '%s\n' 'Database backups completed; copy them off-host and verify restoration.' > "$target/COMPLETE.partial"
mv "$target/COMPLETE.partial" "$target/COMPLETE"
printf 'Private database backup created: %s\n' "$target"

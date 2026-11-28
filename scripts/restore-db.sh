#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")/.."
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
ARCHIVE="${1:?usage: CONFIRM_RESTORE=yes scripts/restore-db.sh backups/daily/file.sql.gz}"
[[ "$ARCHIVE" == *.sql.gz && -f "$ARCHIVE" ]] || { printf 'Backup archive not found\n' >&2; exit 1; }
[[ "${CONFIRM_RESTORE:-}" == "yes" ]] || { printf 'Set CONFIRM_RESTORE=yes after stopping application writes\n' >&2; exit 1; }
gzip -t "$ARCHIVE"
docker compose stop web api
trap 'docker compose start api web >/dev/null 2>&1 || true' EXIT

gzip -dc "$ARCHIVE" | docker compose exec -T db pg_restore \
  -U "${POSTGRES_USER:?set POSTGRES_USER}" -d "${POSTGRES_DB:-pocket_ledger}" \
  --clean --if-exists --no-owner --exit-on-error

docker compose start api web
docker compose ps
printf 'Restore completed. Verify record counts and totals before resuming normal use.\n'

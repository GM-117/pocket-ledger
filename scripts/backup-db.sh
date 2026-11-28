#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")/.."
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
BACKUP_DIR="${BACKUP_DIR:-./backups/daily}"
WEEKLY_DIR="${WEEKLY_DIR:-./backups/weekly}"
mkdir -p "$BACKUP_DIR" "$WEEKLY_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP="$(mktemp "${BACKUP_DIR}/.dump-${STAMP}.sql.XXXXXX")"
OUT="${BACKUP_DIR}/pocket-ledger-${STAMP}.sql.gz"
trap 'rm -f "$TMP"' EXIT

# pg_dump 失败时立即退出，trap 清理临时文件，不生成看似有效的归档。
docker compose exec -T db pg_dump -U "${POSTGRES_USER:?set POSTGRES_USER}" -d "${POSTGRES_DB:-pocket_ledger}" --format=custom > "$TMP"
test -s "$TMP"
gzip -c "$TMP" > "${OUT}.tmp"
mv "${OUT}.tmp" "$OUT"
test -s "$OUT"

if [[ "$(date +%u)" == "1" ]]; then
  cp "$OUT" "${WEEKLY_DIR}/pocket-ledger-${STAMP}.sql.gz"
fi

# 本地保留 7 份日备份、4 份周备份；异地/OBS 保留策略应另行配置。
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'pocket-ledger-*.sql.gz' -print0 | sort -z | head -z -n -7 | xargs -0 -r rm -f
find "$WEEKLY_DIR" -maxdepth 1 -type f -name 'pocket-ledger-*.sql.gz' -print0 | sort -z | head -z -n -4 | xargs -0 -r rm -f

# 可选：预先配置 rclone 的加密 OBS remote，再设置 OBS_REMOTE=obs:bucket/pocket-ledger。
if [[ -n "${OBS_REMOTE:-}" ]]; then
  rclone copy "$OUT" "$OBS_REMOTE/daily" --checksum
fi

printf 'Backup created: %s\n' "$OUT"

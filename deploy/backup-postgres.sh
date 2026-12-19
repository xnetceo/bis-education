#!/usr/bin/env bash
# ==============================================================================
# Blue Education — Kunlik avtomatik PostgreSQL zaxira nusxa (14 kunlik saqlash)
#
# Cron orqali har kecha soat 03:00 da ishga tushirish (crontab -e):
#   0 3 * * * /opt/blue-education/deploy/backup-postgres.sh >> /var/log/blue-pg-backup.log 2>&1
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${ENV_FILE:-${PROJECT_DIR}/.env.selfhost}"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

PG_CONTAINER="${PG_CONTAINER:-blue-postgres}"
POSTGRES_DB="${POSTGRES_DB:-blue_edu}"
POSTGRES_USER="${POSTGRES_USER:-blue_admin}"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_DIR}/backups/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y-%m-%d_%H-%M-%S)"
OUT_FILE="${BACKUP_DIR}/${POSTGRES_DB}_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

if ! docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
  echo "[$(date -Iseconds)] [XATO] '${PG_CONTAINER}' konteyneri topilmadi." >&2
  exit 1
fi

echo "[$(date -Iseconds)] Zaxira nusxa olinmoqda -> ${OUT_FILE}"
docker exec "$PG_CONTAINER" pg_dump \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --no-owner \
  --no-acl \
  | gzip -9 > "${OUT_FILE}.tmp"

# Arxiv butunligini tekshirish
gzip -t "${OUT_FILE}.tmp"
mv "${OUT_FILE}.tmp" "$OUT_FILE"

SIZE_HUMAN="$(du -h "$OUT_FILE" | awk '{print $1}')"
echo "[$(date -Iseconds)] [OK] Tayyor: ${OUT_FILE} (${SIZE_HUMAN})"

# 14 kundan eski zaxiralarni avtomatik tozalash
DELETED_COUNT="$(find "$BACKUP_DIR" -type f -name "${POSTGRES_DB}_*.sql.gz" -mtime +"${RETENTION_DAYS}" -print -delete | wc -l | tr -d ' ')"
echo "[$(date -Iseconds)] Eski zaxiralar tozalandi (>${RETENTION_DAYS} kun): ${DELETED_COUNT} ta fayl"

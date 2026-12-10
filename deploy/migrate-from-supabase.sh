#!/usr/bin/env bash
# ==============================================================================
# Blue Education — Supabase -> Lokal PostgreSQL migratsiya skripti
#
# Ishlatish:
#   SOURCE_DATABASE_URL="postgresql://postgres.<ref>:<pass>@aws-0-....pooler.supabase.com:5432/postgres?sslmode=require" \
#     ./deploy/migrate-from-supabase.sh --dry-run
#
# Haqiqiy ko'chirish uchun `--dry-run` bayrog'isiz ishga tushiring:
#   SOURCE_DATABASE_URL="..." ./deploy/migrate-from-supabase.sh
# ==============================================================================
set -euo pipefail

DRY_RUN=false
for arg in "$@"; do
  case "$arg" in
    --dry-run|-n)
      DRY_RUN=true
      ;;
    --help|-h)
      echo "Ishlatish: SOURCE_DATABASE_URL=\"postgresql://...\" $0 [--dry-run]"
      exit 0
      ;;
    *)
      echo "[XATO] Noma'lum parametr: $arg" >&2
      exit 1
      ;;
  esac
done

ENV_FILE="${ENV_FILE:-.env.selfhost}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

SOURCE_DATABASE_URL="${SOURCE_DATABASE_URL:-}"
if [[ -z "$SOURCE_DATABASE_URL" ]]; then
  echo "[XATO] SOURCE_DATABASE_URL muhit o'zgaruvchisi berilmagan." >&2
  echo "Misol: SOURCE_DATABASE_URL='postgresql://postgres:PASS@db.xxx.supabase.co:5432/postgres?sslmode=require' $0" >&2
  exit 1
fi

PG_CONTAINER="${PG_CONTAINER:-blue-postgres}"
TARGET_DB="${POSTGRES_DB:-blue_edu}"
TARGET_USER="${POSTGRES_USER:-blue_admin}"
DUMP_DIR="${DUMP_DIR:-./deploy/tmp_migration}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
DUMP_FILE="${DUMP_DIR}/supabase_public_${TIMESTAMP}.sql"

if ! command -v docker >/dev/null 2>&1; then
  echo "[XATO] docker topilmadi. Avval Docker o'rnating." >&2
  exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
  echo "[XATO] '${PG_CONTAINER}' konteyneri ishlab turmayapti. Avval 'docker compose up -d postgres' buyrug'ini bajaring." >&2
  exit 1
fi

mkdir -p "$DUMP_DIR"

echo "==> 1/4: Manba (Supabase) ulanishi tekshirilmoqda..."
docker exec -i "$PG_CONTAINER" psql "$SOURCE_DATABASE_URL" -c "SELECT current_database(), count(*) AS public_tables FROM information_schema.tables WHERE table_schema = 'public';"

if [[ "$DRY_RUN" == "true" ]]; then
  echo "==> [DRY-RUN] Manba bazasidagi jadvallar ro'yxati:"
  docker exec -i "$PG_CONTAINER" psql "$SOURCE_DATABASE_URL" -c "\dt public.*"
  echo "==> [DRY-RUN] Muvaffaqiyatli tekshirildi. Hech qanday ma'lumot yozilmadi."
  exit 0
fi

echo "==> 2/4: Lokal bazadan ehtiyot nusxa (pre-migration backup) olinmoqda..."
PRE_BACKUP="${DUMP_DIR}/pre_migration_local_${TIMESTAMP}.sql.gz"
docker exec "$PG_CONTAINER" pg_dump -U "$TARGET_USER" -d "$TARGET_DB" --no-owner --no-acl | gzip -9 > "$PRE_BACKUP"
echo "    Saqlandi: $PRE_BACKUP"

echo "==> 3/4: Supabase 'public' sxemasi va barcha ma'lumotlar yuklab olinmoqda..."
docker exec "$PG_CONTAINER" pg_dump \
  "$SOURCE_DATABASE_URL" \
  --schema=public \
  --no-owner \
  --no-acl \
  --clean \
  --if-exists \
  --format=plain \
  > "$DUMP_FILE"

if [[ ! -s "$DUMP_FILE" ]]; then
  echo "[XATO] Dump fayli bo'sh chiqdi. Migratsiya to'xtatildi." >&2
  exit 1
fi

echo "==> 4/4: Lokal PostgreSQL (${TARGET_DB}) bazasiga xavfsiz quyilmoqda..."
docker exec -i "$PG_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$TARGET_USER" -d "$TARGET_DB" < "$DUMP_FILE"

echo "==> Tekshiruv: Lokal bazadagi asosiy jadvallar qatorlari soni:"
docker exec -i "$PG_CONTAINER" psql -U "$TARGET_USER" -d "$TARGET_DB" -c "
  SELECT relname AS table_name, n_live_tup AS approx_rows
  FROM pg_stat_user_tables
  WHERE schemaname = 'public'
  ORDER BY relname;
"

echo ""
echo "[OK] Migratsiya muvaffaqiyatli yakunlandi!"
echo "Eslatma: Tekshiruvdan so'ng vaqtinchalik dump faylini o'chirib tashlang: rm -rf '${DUMP_DIR}'"

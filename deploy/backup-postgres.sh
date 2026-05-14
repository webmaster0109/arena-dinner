#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

require_env_file

DB_NAME="$(require_env_value DB_NAME)"
DB_USER="$(require_env_value DB_USER)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/${DB_NAME}_${STAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

cd "$ROOT_DIR"

compose exec -T db pg_dump -U "$DB_USER" "$DB_NAME" | gzip -9 > "$OUT"
echo "Wrote $OUT"

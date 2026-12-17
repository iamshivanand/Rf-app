#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DATABASE_URL="${DATABASE_URL:?DATABASE_URL must be set}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/rfapp-${STAMP}.dump"

pg_dump --format=custom --no-owner --no-acl --dbname="$DATABASE_URL" --file="$OUT_FILE"
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"

# Verify archive readability
pg_restore --list "$OUT_FILE" > /dev/null

# Prune old backups
find "$BACKUP_DIR" -type f -name "rfapp-*.dump*" -mtime +"$RETENTION_DAYS" -delete
echo "Backup verified: $OUT_FILE"

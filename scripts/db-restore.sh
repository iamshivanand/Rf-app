#!/usr/bin/env bash
set -euo pipefail

DUMP_FILE="${1:?Usage: db-restore.sh <path-to-dump>}"
TARGET_DATABASE_URL="${TARGET_DATABASE_URL:?TARGET_DATABASE_URL must be set (use an isolated verification DB)}"

if [ -f "${DUMP_FILE}.sha256" ]; then
  sha256sum -c "${DUMP_FILE}.sha256"
fi

pg_restore --clean --if-exists --no-owner --no-acl --dbname="$TARGET_DATABASE_URL" "$DUMP_FILE"
echo "Restore completed into target database."

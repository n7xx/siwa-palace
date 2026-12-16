#!/bin/sh
# One-shot PostgreSQL backup (custom format) with a SHA-256 sidecar.
#
# This script deliberately has NO default destination and NO retention /
# deletion logic: where backups live (off-host copy, encryption, custody,
# RPO/RTO) is an owner decision recorded in docs/ops-runbook.md. It only
# writes a new timestamped dump into a directory the operator names.
#
# Required env:
#   BACKUP_DATABASE_URL  connection string for the SELECT-only siwa_backup
#                        role (never siwa_runtime / siwa_migrator / superuser
#                        in staging/production). Passed via environment so
#                        it never appears in the process list.
#   BACKUP_DIR           existing directory to write into.
# Optional env:
#   PG_BIN               directory containing pg_dump (default: PATH).
#   STORAGE_ROOT         if set, also tar the storage binaries next to the
#                        dump (database and files must be backed up as a
#                        pair; see docs/ops-runbook.md).
set -eu

: "${BACKUP_DATABASE_URL:?set BACKUP_DATABASE_URL to the siwa_backup connection string}"
: "${BACKUP_DIR:?set BACKUP_DIR to an existing backup directory}"
[ -d "$BACKUP_DIR" ] || { echo "BACKUP_DIR is not a directory: $BACKUP_DIR" >&2; exit 1; }

case "$BACKUP_DATABASE_URL" in
  *siwa_runtime*|*siwa_migrator*)
    echo "refusing to back up as siwa_runtime/siwa_migrator; use siwa_backup" >&2
    exit 1
    ;;
esac

PG_DUMP="${PG_BIN:+$PG_BIN/}pg_dump"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump="$BACKUP_DIR/siwa-$stamp.dump"
tmp="$dump.partial"

# Write to .partial first so an interrupted run never looks like a backup.
"$PG_DUMP" --format=custom --no-owner --no-privileges \
  --dbname="$BACKUP_DATABASE_URL" --file="$tmp"
mv "$tmp" "$dump"

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$BACKUP_DIR" && sha256sum "$(basename "$dump")") > "$dump.sha256"
elif command -v shasum >/dev/null 2>&1; then
  (cd "$BACKUP_DIR" && shasum -a 256 "$(basename "$dump")") > "$dump.sha256"
else
  echo "no sha256sum/shasum found; dump written without checksum sidecar" >&2
fi

echo "backup written: $dump"

if [ -n "${STORAGE_ROOT:-}" ]; then
  [ -d "$STORAGE_ROOT" ] || { echo "STORAGE_ROOT is not a directory: $STORAGE_ROOT" >&2; exit 1; }
  tarball="$BACKUP_DIR/siwa-storage-$stamp.tar"
  tar -cf "$tarball.partial" -C "$STORAGE_ROOT" .
  mv "$tarball.partial" "$tarball"
  echo "storage archive written: $tarball"
fi

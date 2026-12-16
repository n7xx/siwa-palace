#!/bin/sh
# Verify (default) or restore a backup produced by scripts/backup.sh.
#
# Default mode is read-only verification: checksum sidecar (if present)
# plus `pg_restore --list`, proving the archive is readable and complete.
# It touches no database.
#
# Restore mode is destructive to the TARGET database and therefore needs
# two explicit operator inputs, and refuses obvious production targets:
#   RESTORE_DATABASE_URL   target connection string (a scratch/staging DB)
#   RESTORE_CONFIRM=yes    explicit confirmation
# Restoring over production is never done by this script; that is an
# owner-gated incident procedure (docs/ops-runbook.md).
#
# Usage: restore-verify.sh <dump-file>
set -eu

dump="${1:?usage: restore-verify.sh <dump-file>}"
[ -f "$dump" ] || { echo "dump not found: $dump" >&2; exit 1; }
PG_RESTORE="${PG_BIN:+$PG_BIN/}pg_restore"

if [ -f "$dump.sha256" ]; then
  dir="$(dirname "$dump")"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$dir" && sha256sum -c "$(basename "$dump").sha256")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$dir" && shasum -a 256 -c "$(basename "$dump").sha256")
  else
    echo "no sha256sum/shasum found; skipping checksum verification" >&2
  fi
else
  echo "warning: no checksum sidecar for $dump" >&2
fi

entries="$("$PG_RESTORE" --list "$dump" | grep -c ';' || true)"
echo "archive readable: $entries TOC entries"

if [ -z "${RESTORE_DATABASE_URL:-}" ]; then
  echo "verify-only mode (set RESTORE_DATABASE_URL + RESTORE_CONFIRM=yes to restore)"
  exit 0
fi

[ "${RESTORE_CONFIRM:-}" = "yes" ] || {
  echo "refusing to restore without RESTORE_CONFIRM=yes" >&2
  exit 1
}
case "$RESTORE_DATABASE_URL" in
  *siwapalace.com*|*production*|*prod*)
    echo "refusing to restore into a target that looks like production" >&2
    exit 1
    ;;
esac

echo "restoring into target database (existing objects are dropped first)..."
"$PG_RESTORE" --clean --if-exists --no-owner --no-privileges \
  --single-transaction --dbname="$RESTORE_DATABASE_URL" "$dump"
echo "restore complete; run migrations and /readyz checks before serving traffic"

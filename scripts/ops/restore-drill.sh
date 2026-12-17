#!/bin/sh
# Restore drill: restore a backup into a disposable drill database and
# verify the result. This is the rehearsal that proves backups work;
# it is never a production restore.
#
# Safety guards, all fail-closed:
#   - The target database name must end in _drill or _restore_test.
#   - The target must be empty unless ALLOW_NONEMPTY_DRILL=1.
#   - Encrypted dumps are refused here; decrypt first with the
#     operator-held key into a temporary directory, then drill that.
#
# Required environment:
#   BACKUP_DIR_PATH       backup directory from backup.sh
#   RESTORE_DATABASE_URL  postgres URL of the disposable drill database
# Optional:
#   EXPECTED_TABLES       minimum public table count (default 1)
#   EXPECTED_FINGERPRINT_FILE  db-fingerprint.sh output captured from the
#                         source under a write freeze; the restored drill
#                         database must match it table for table (exact
#                         counts and row checksums) or the drill fails.
#                         This is the ETL/cutover rollback gate: a
#                         mismatch means do not cut over.
#   DRY_RUN=1             print the plan, change nothing
#
# Output ends with restore_seconds=<n> so RTO can be tracked over time.
set -eu

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

[ -n "${BACKUP_DIR_PATH:-}" ] || die "BACKUP_DIR_PATH is required"
[ -n "${RESTORE_DATABASE_URL:-}" ] || die "RESTORE_DATABASE_URL is required"
[ -d "$BACKUP_DIR_PATH" ] || die "not a directory: $BACKUP_DIR_PATH"

# Extract the database name from the URL path, ignoring any query.
DB_NAME="$(printf '%s' "$RESTORE_DATABASE_URL" | sed -E 's#^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*/([^/?]+).*#\1#')"
case "$DB_NAME" in
  *_drill|*_restore_test) ;;
  *) die "refusing: target database '$DB_NAME' must end in _drill or _restore_test" ;;
esac

if [ -f "$BACKUP_DIR_PATH/database.dump.age" ] || [ -f "$BACKUP_DIR_PATH/database.dump.gpg" ]; then
  die "backup is encrypted; decrypt database.dump with the operator key first, then drill the plaintext copy"
fi
[ -f "$BACKUP_DIR_PATH/database.dump" ] || die "database.dump missing in $BACKUP_DIR_PATH"

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ "${DRY_RUN:-}" = "1" ]; then
  log "DRY_RUN would verify $BACKUP_DIR_PATH and restore into drill database $DB_NAME"
  exit 0
fi

"$SCRIPT_DIR/verify-backup.sh" "$BACKUP_DIR_PATH"

command -v psql >/dev/null 2>&1 || die "psql is not installed"
command -v pg_restore >/dev/null 2>&1 || die "pg_restore is not installed"

EXISTING="$(psql "$RESTORE_DATABASE_URL" -Atc \
  "select count(*) from pg_tables where schemaname='public'")"
if [ "$EXISTING" != "0" ] && [ "${ALLOW_NONEMPTY_DRILL:-}" != "1" ]; then
  die "drill database $DB_NAME already has $EXISTING public tables; use a fresh drill database or set ALLOW_NONEMPTY_DRILL=1"
fi

START="$(date +%s)"
log "restoring into drill database $DB_NAME"
# --no-owner/--no-privileges: the drill proves data and schema restore
# without depending on production role passwords existing in the drill
# cluster. Role and grant restoration is rehearsed separately through
# backend/db/bootstrap-roles.sql plus migrations.
pg_restore --dbname="$RESTORE_DATABASE_URL" --no-owner --no-privileges \
  --exit-on-error "$BACKUP_DIR_PATH/database.dump"
END="$(date +%s)"

TABLES="$(psql "$RESTORE_DATABASE_URL" -Atc \
  "select count(*) from pg_tables where schemaname='public'")"
MIN_TABLES="${EXPECTED_TABLES:-1}"
log "restored public_tables=$TABLES"
[ "$TABLES" -ge "$MIN_TABLES" ] || die "expected at least $MIN_TABLES public tables, found $TABLES"

# Exact per-table row counts, printed for comparison against the source
# snapshot taken at backup time. This reads only the drill database.
psql "$RESTORE_DATABASE_URL" -Atc \
  "select 'table=' || tablename || ' rows=' ||
          (xpath('/row/c/text()',
                 query_to_xml(format('select count(*) as c from %I.%I', schemaname, tablename),
                              false, true, '')))[1]::text
     from pg_tables where schemaname='public' order by tablename" \
  | while IFS= read -r line; do log "$line"; done

if [ -n "${EXPECTED_FINGERPRINT_FILE:-}" ]; then
  [ -f "$EXPECTED_FINGERPRINT_FILE" ] || die "EXPECTED_FINGERPRINT_FILE not found: $EXPECTED_FINGERPRINT_FILE"
  log "comparing restored fingerprint against $EXPECTED_FINGERPRINT_FILE"
  FINGERPRINT_DATABASE_URL="$RESTORE_DATABASE_URL" \
  EXPECTED_FILE="$EXPECTED_FINGERPRINT_FILE" \
    "$SCRIPT_DIR/db-fingerprint.sh" >/dev/null \
    || die "restored fingerprint does not match the source fingerprint; drill FAILED"
  log "restored fingerprint MATCHES source (counts and checksums)"
fi

log "restore drill PASSED database=$DB_NAME restore_seconds=$((END - START))"

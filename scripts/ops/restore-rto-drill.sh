#!/bin/sh
# Restore RTO drill: restore the latest restic snapshot into a
# disposable drill database, verify it against the fingerprint stored
# in that snapshot, and print the measured restore time. This codifies
# the live drill proven on staging on 2026-12-17 (snapshot 9974ef35,
# 30 public tables, schema_migrations=11, fingerprint match, RTO 3 s
# against the 4 hour target, staging healthy afterwards). It is a
# rehearsal only, never a production restore.
#
# Run inside the backup container, where the restic, AWS, and
# PGPASSWORD environment already exists. No secret is ever printed;
# the database password travels via PGPASSWORD, never in a URL.
#
# The drill database must already exist, empty and owned by
# siwa_backup. Create it as superuser before the drill, for example:
#   CREATE DATABASE siwa_restore_drill OWNER siwa_backup;
# and drop it as superuser afterwards. This script never creates or
# drops databases, and refuses any target whose name does not end in
# _drill or _restore_test.
#
# Environment (all optional):
#   BACKUP_TAG         restic tag (default siwa-palace-staging)
#   DRILL_DATABASE     target database (default siwa_restore_drill;
#                      must end in _drill or _restore_test)
#   DB_HOST            database host (default db)
#   DB_USER            restore role (default siwa_backup)
#   FINGERPRINT_SCRIPT default /ops/db-fingerprint.sh
#   BACKUP_WORK_DIR    parent for the temp restore dir (default
#                      /backups; override exists for stubbed tests)
#   KEEP_DRILL=1       keep the temp restore dir for inspection
#
# Ownership caveat, proven live: restic restore can exit nonzero with
# an lchown "operation not permitted" error when the backup container
# drops all capabilities, even though every file restored fine. That
# nonzero exit is tolerated only after the dump and fingerprint files
# are verified present; if either is missing the drill fails.
set -eu

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

BACKUP_TAG="${BACKUP_TAG:-siwa-palace-staging}"
DRILL_DATABASE="${DRILL_DATABASE:-siwa_restore_drill}"
DB_HOST="${DB_HOST:-db}"
DB_USER="${DB_USER:-siwa_backup}"
FINGERPRINT_SCRIPT="${FINGERPRINT_SCRIPT:-/ops/db-fingerprint.sh}"
BACKUP_WORK_DIR="${BACKUP_WORK_DIR:-/backups}"

# Fail closed on anything that could reach a real database or break
# out of the fingerprint URL. Plain names only, drill suffix required.
case "$DRILL_DATABASE" in
  *[!a-z0-9_]*|"") die "DRILL_DATABASE must be a plain database name" ;;
esac
case "$DRILL_DATABASE" in
  *_drill|*_restore_test) ;;
  *) die "refusing: drill database '$DRILL_DATABASE' must end in _drill or _restore_test" ;;
esac
case "$DB_HOST" in *[!a-zA-Z0-9._-]*|"") die "DB_HOST must be a plain host name" ;; esac
case "$DB_USER" in *[!a-z0-9_]*|"") die "DB_USER must be a plain role name" ;; esac
case "$BACKUP_TAG" in *[!a-zA-Z0-9._-]*|"") die "BACKUP_TAG must be a plain tag" ;; esac
[ -f "$FINGERPRINT_SCRIPT" ] || die "fingerprint script missing: $FINGERPRINT_SCRIPT"
command -v restic >/dev/null 2>&1 || die "restic is not installed (run inside the backup container)"
command -v pg_restore >/dev/null 2>&1 || die "pg_restore is not installed"
command -v psql >/dev/null 2>&1 || die "psql is not installed"

mkdir -p "$BACKUP_WORK_DIR"
WORK="$(mktemp -d "$BACKUP_WORK_DIR/restore-drill.XXXXXX")"
cleanup() {
  if [ "${KEEP_DRILL:-}" = "1" ]; then
    log "KEEP_DRILL=1: restored files kept in $WORK"
  else
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

START="$(date +%s)"
log "restore RTO drill: tag=$BACKUP_TAG database=$DRILL_DATABASE"
restic_status=0
restic restore latest --tag "$BACKUP_TAG" --target "$WORK" || restic_status=$?

# Newest dump and fingerprint in the restored tree (timestamped names
# sort chronologically). The snapshot also carries the storage tree;
# only the database pair is drilled here.
dump_file="$(find "$WORK" -type f -name '*.dump' | sort | tail -n 1)"
fingerprint_file="$(find "$WORK" -type f -name '*.fingerprint.txt' | sort | tail -n 1)"
if [ -z "$dump_file" ] || [ -z "$fingerprint_file" ]; then
  die "restic restore (exit $restic_status) left no dump/fingerprint pair under $WORK; drill FAILED"
fi
if [ "$restic_status" -ne 0 ]; then
  log "restic restore exited $restic_status but dump and fingerprint are present; tolerating the known lchown ownership-metadata failure (cap_drop ALL) and continuing"
fi
log "restoring $(basename "$dump_file") into drill database $DRILL_DATABASE"

# --no-owner/--no-privileges: the drill proves schema and data restore
# into a database owned by the backup role, without depending on
# production roles existing with the same grants.
pg_restore -h "$DB_HOST" -U "$DB_USER" -d "$DRILL_DATABASE" \
  --no-owner --no-privileges --exit-on-error "$dump_file"

tables="$(psql -h "$DB_HOST" -U "$DB_USER" -d "$DRILL_DATABASE" -Atc \
  "select count(*) from pg_tables where schemaname='public'")"
case "$tables" in *[!0-9]*|"") die "could not count restored public tables" ;; esac
log "restored public_tables=$tables"

# Exact counts and per-table checksums against the fingerprint taken
# at backup time. A mismatch fails the drill; it is never eyeballed.
FINGERPRINT_DATABASE_URL="postgres://$DB_USER@$DB_HOST:5432/$DRILL_DATABASE" \
  EXPECTED_FILE="$fingerprint_file" \
  sh "$FINGERPRINT_SCRIPT" >/dev/null \
  || die "restored fingerprint does not match the snapshot fingerprint; drill FAILED"
log "restored fingerprint MATCHES snapshot (counts and checksums)"

END="$(date +%s)"
printf 'RESTORE_RTO_OK rto_seconds=%s tables=%s\n' "$((END - START))" "$tables"
log "restore RTO drill PASSED database=$DRILL_DATABASE; drop the drill database as superuser when done"

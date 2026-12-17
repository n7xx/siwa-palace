#!/bin/sh
# Database fingerprint: exact per-table row counts plus a SHA-256 over
# every row, for ETL / restore / cutover verification.
#
# Why: "the restore printed some counts" is not proof. This produces a
# stable, diffable fingerprint of a database so a source snapshot and a
# target (restored drill, ETL target, post-cutover production) can be
# compared mechanically, and any mismatch fails the gate instead of
# being eyeballed. Output contains counts and hashes only, never row
# data, so it is safe to paste into a report or commit to an ops log.
#
# Usage:
#   FINGERPRINT_DATABASE_URL=<url> scripts/ops/db-fingerprint.sh > source.txt
#   FINGERPRINT_DATABASE_URL=<url> EXPECTED_FILE=source.txt \
#     scripts/ops/db-fingerprint.sh            # exit 1 on any mismatch
#   scripts/ops/db-fingerprint.sh --compare expected.txt actual.txt
#
# Optional environment:
#   EXCLUDE_TABLES   comma-separated public tables to skip (for example
#                    schema_migrations,session when the target was
#                    migrated fresh instead of restored). Default: none,
#                    every public table is fingerprinted.
#   FINGERPRINT_STATEMENT_TIMEOUT_MS  per-statement bound (default
#                    120000, 1000..1800000). The fingerprint is a full
#                    scan per table by design; it is an operator tool
#                    for a write-frozen or drill database, not a
#                    request-path query.
#   DRY_RUN=1        print the plan, connect to nothing.
#
# Determinism: sessions pin timezone=UTC, datestyle, bytea_output and
# extra_float_digits, and rows are hashed as a multiset (per-row
# SHA-256 of the row text, aggregated in hash order), so physical row
# order and insertion order do not affect the result. The same schema
# (same migrations) is required on both sides: row text includes every
# column in table order. Both sides must run the same PostgreSQL major
# version for text formatting to match. The connection is forced
# read-only at the session level regardless of the role used; prefer
# the SELECT-only siwa_backup role where it exists.
set -eu

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ) db-fingerprint: $*" >&2; }
die() { log "ERROR: $*"; exit 1; }

# Pure file comparison, also used internally after generating a
# fingerprint. Prints one line per differing table (counts and hashes
# only) and exits 1 when the two fingerprints differ in any table,
# including tables present on only one side.
compare_files() {
  expected="$1"
  actual="$2"
  [ -f "$expected" ] || die "expected fingerprint not found: $expected"
  [ -f "$actual" ] || die "actual fingerprint not found: $actual"
  # Only table= lines participate; comments or log noise are ignored.
  exp_sorted="$(grep '^table=' "$expected" | sort || true)"
  act_sorted="$(grep '^table=' "$actual" | sort || true)"
  [ -n "$exp_sorted" ] || die "expected fingerprint has no table= lines: $expected"
  [ -n "$act_sorted" ] || die "actual fingerprint has no table= lines: $actual"
  if [ "$exp_sorted" = "$act_sorted" ]; then
    tables="$(printf '%s\n' "$exp_sorted" | wc -l | tr -d ' ')"
    log "fingerprint MATCH tables=$tables"
    return 0
  fi
  log "fingerprint MISMATCH (expected vs actual):"
  exp_tmp="$(mktemp)"
  act_tmp="$(mktemp)"
  printf '%s\n' "$exp_sorted" > "$exp_tmp"
  printf '%s\n' "$act_sorted" > "$act_tmp"
  # Lines only in expected are prefixed '-', only in actual '+'.
  comm -3 "$exp_tmp" "$act_tmp" \
    | sed -e 's/^\t/+ /' -e 's/^table=/- table=/' >&2 || true
  rm -f "$exp_tmp" "$act_tmp"
  return 1
}

if [ "${1:-}" = "--compare" ]; then
  [ $# -eq 3 ] || die "usage: db-fingerprint.sh --compare <expected> <actual>"
  compare_files "$2" "$3"
  exit $?
fi
[ $# -eq 0 ] || die "usage: db-fingerprint.sh [--compare <expected> <actual>]"

[ -n "${FINGERPRINT_DATABASE_URL:-}" ] || die "FINGERPRINT_DATABASE_URL is required"

EXCLUDE_TABLES="${EXCLUDE_TABLES:-}"
case "$EXCLUDE_TABLES" in
  *[!a-z0-9_,]*|,*|*,|*,,*) die "EXCLUDE_TABLES must be comma-separated table names" ;;
esac

TIMEOUT_MS="${FINGERPRINT_STATEMENT_TIMEOUT_MS:-120000}"
case "$TIMEOUT_MS" in
  *[!0-9]*|"") die "FINGERPRINT_STATEMENT_TIMEOUT_MS must be an integer" ;;
esac
[ "$TIMEOUT_MS" -ge 1000 ] && [ "$TIMEOUT_MS" -le 1800000 ] \
  || die "FINGERPRINT_STATEMENT_TIMEOUT_MS must be between 1000 and 1800000"

if [ "${DRY_RUN:-}" = "1" ]; then
  log "DRY_RUN would fingerprint every public table (exclude=${EXCLUDE_TABLES:-none}, statement_timeout_ms=$TIMEOUT_MS, read-only)"
  exit 0
fi

command -v psql >/dev/null 2>&1 || die "psql is not installed (run inside the postgres:18 image)"

# Session pins for deterministic row text, enforced read-only. These
# travel via PGOPTIONS so both psql invocations share them and no
# credential ever appears on a command line beyond the URL psql needs.
PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=${TIMEOUT_MS} -c timezone=UTC -c datestyle=ISO,MDY -c bytea_output=hex -c extra_float_digits=0"
export PGOPTIONS

# Build the exclusion list as a SQL text array. Names were validated
# above to [a-z0-9_,] only, so interpolation cannot break out.
if [ -n "$EXCLUDE_TABLES" ]; then
  EXCLUDE_SQL="ARRAY['$(printf '%s' "$EXCLUDE_TABLES" | sed "s/,/','/g")']"
else
  EXCLUDE_SQL="ARRAY[]::text[]"
fi

# Generate one SELECT per public table, then run them in one session.
# Per-row hash: sha256 of the canonical row text. Table hash: sha256
# of the per-row hex hashes concatenated in sorted order (a multiset
# hash: duplicates count, physical order does not). An empty table
# hashes the empty string, which is still a comparable value.
GENERATED_SQL="$(psql "$FINGERPRINT_DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
  SELECT format(
    \$fmt\$SELECT 'table=%s rows=' || count(*) || ' sha256=' || encode(sha256(convert_to(coalesce(string_agg(h, '' ORDER BY h), ''), 'UTF8')), 'hex') FROM (SELECT encode(sha256(convert_to(t::text, 'UTF8')), 'hex') AS h FROM %I.%I t) s;\$fmt\$,
    tablename, schemaname, tablename)
    FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename <> ALL ($EXCLUDE_SQL)
   ORDER BY tablename")"

[ -n "$GENERATED_SQL" ] || die "no public tables found to fingerprint"

ACTUAL_FILE=""
if [ -n "${EXPECTED_FILE:-}" ]; then
  ACTUAL_FILE="$(mktemp)"
  trap 'rm -f "$ACTUAL_FILE"' EXIT INT TERM
  printf '%s\n' "$GENERATED_SQL" \
    | psql "$FINGERPRINT_DATABASE_URL" -v ON_ERROR_STOP=1 -At > "$ACTUAL_FILE"
  cat "$ACTUAL_FILE"
  compare_files "$EXPECTED_FILE" "$ACTUAL_FILE"
else
  printf '%s\n' "$GENERATED_SQL" \
    | psql "$FINGERPRINT_DATABASE_URL" -v ON_ERROR_STOP=1 -At
fi

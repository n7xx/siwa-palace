#!/bin/sh
# Idempotent DB role bootstrap (see bootstrap-roles.sql). Runs as the cluster
# superuser via the standard PG* environment (PGHOST/PGPORT/PGUSER/PGDATABASE
# or a libpq service). Passwords come from the secret store, never from Git.
set -eu

: "${SIWA_MIGRATOR_PASSWORD:?set SIWA_MIGRATOR_PASSWORD from the secret store}"
: "${SIWA_RUNTIME_PASSWORD:?set SIWA_RUNTIME_PASSWORD from the secret store}"
: "${SIWA_BACKUP_PASSWORD:?set SIWA_BACKUP_PASSWORD from the secret store}"

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SQL_FILE=${SIWA_BOOTSTRAP_SQL:-"$SCRIPT_DIR/bootstrap-roles.sql"}

psql -v ON_ERROR_STOP=1 \
  -v migrator_password="$SIWA_MIGRATOR_PASSWORD" \
  -v runtime_password="$SIWA_RUNTIME_PASSWORD" \
  -v backup_password="$SIWA_BACKUP_PASSWORD" \
  -f "$SQL_FILE"

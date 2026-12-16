#!/bin/sh
# PostgreSQL docker-entrypoint init hook: runs once, on a fresh data volume,
# as the POSTGRES_USER superuser against POSTGRES_DB. Creates the
# migrator/runtime/backup LOGIN roles and transfers ownership to the
# migrator. On an existing volume this does not re-run; use
# backend/db/bootstrap-roles.sh manually instead (idempotent).
set -eu

: "${SIWA_MIGRATOR_PASSWORD:?set SIWA_MIGRATOR_PASSWORD in Dokploy or .env.staging}"
: "${SIWA_RUNTIME_PASSWORD:?set SIWA_RUNTIME_PASSWORD in Dokploy or .env.staging}"
: "${SIWA_BACKUP_PASSWORD:?set SIWA_BACKUP_PASSWORD in Dokploy or .env.staging}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  -v migrator_password="$SIWA_MIGRATOR_PASSWORD" \
  -v runtime_password="$SIWA_RUNTIME_PASSWORD" \
  -v backup_password="$SIWA_BACKUP_PASSWORD" \
  -f /opt/siwa/bootstrap-roles.sql

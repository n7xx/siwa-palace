# Backend ops runbook

What exists, how to operate it, and which decisions are still the owner's.
Nothing here invents an external backup destination, monitoring vendor,
or schedule: those are owner gates listed at the end.

## Health and readiness

- `GET /healthz`: liveness only, no database dependency. Container
  HEALTHCHECK and compose use this. A failing healthz means restart.
- `GET /readyz`: readiness. One query, hard 2 s budget; returns
  PostgreSQL major, migrations applied, and pool
  `{total, idle, waiting}`. 503 `not_ready` when the database is
  unreachable or wedged. Neither endpoint is proxied to the browser;
  keep them private to the container network.
- Alert-worthy: readyz 503 for more than a minute, pool `waiting > 0`
  sustained, backend restarts, email outbox `failed` growth
  (`GET /api/admin/ops/email-outbox?status=failed`), storage sweep
  dry-run candidate growth.

## Logging

Structured JSON (pino) to stdout; the platform owns collection/rotation.
`LOG_LEVEL` env (default `info`). Every response carries a
server-generated `x-request-id`; log lines carry the same id (`reqId`).
Authorization, cookie, set-cookie, and password/token/secret fields are
redacted. Boot logs ops posture as booleans/provider names only, never
secret values. Client 4xx log at warn without stack; 5xx log the error.

## Deploy and migrations

Migrations are an explicit operator step, never automatic on boot:
`docker compose -f docker-compose.staging.yml --profile tools run --rm migrate`
(as `siwa_migrator`). The runner is checksum-guarded, advisory-locked,
and fails on lock contention instead of queueing. Deploy order: backup,
migrate, start backend, check `/readyz` (migrations count, pool), then
web. Rollback is forward-fix or restore; there are no down migrations.

## Backup

Two artifacts, always as a pair: the PostgreSQL dump and the storage
volume (binaries). A database-only restore resurrects metadata rows
whose files are gone.

- Compose one-shot (existing): `--profile backup run --rm backup` writes
  a timestamped custom-format dump as `siwa_backup` to the backup volume.
- `backend/scripts/backup.sh`: same dump plus SHA-256 sidecar, optional
  storage tarball when `STORAGE_ROOT` is set. Requires explicit
  `BACKUP_DATABASE_URL` (siwa_backup) and `BACKUP_DIR`; refuses runtime/
  migrator roles; writes `.partial` first so an interrupted run never
  looks like a backup. No retention/deletion logic on purpose.
- Copy dumps off-host and encrypt them. Destination, encryption key
  custody, retention, RPO, and RTO are owner decisions (below); until
  they are made, treat every backup as unproven.

## Restore

- Verify any dump read-only first: `backend/scripts/restore-verify.sh
<dump>` checks the checksum sidecar and lists the archive TOC.
- Restore into a scratch/staging database only:
  `RESTORE_DATABASE_URL=... RESTORE_CONFIRM=yes restore-verify.sh <dump>`.
  The script refuses targets that look like production. After restore:
  run migrations, restore the storage tarball into `STORAGE_ROOT`, start
  the backend, check `/readyz`, spot-check counts against the dump date.
- Rehearse this on staging before real data exists, and time it. The
  measured time is the only honest RTO input.
- Production restore is an owner-gated incident procedure, never a
  script default.

## Routine operations (admin endpoints, all audited)

- Email outbox: `GET /api/admin/ops/status`,
  `GET /api/admin/ops/email-outbox`, `POST .../flush`,
  `POST .../:id/retry`. No background scheduler runs yet; flush/sweep
  are explicit admin actions until a scheduler is separately approved.
  Outbound calls are timeout-bounded (Resend 10 s, Turnstile 8 s);
  retries happen at the outbox layer with backoff and the row id as the
  provider idempotency key, never as blind in-request retries.
- Storage sweep: dry-run by default; deletion also requires
  `STORAGE_SWEEP_DELETE_ENABLED=true`. Review the dry-run plan first.
- Load smoke: `LOAD_BASE_URL=http://127.0.0.1:3001 node
backend/scripts/load-smoke.mjs` (read-only GETs, capped counts,
  non-local targets refused without `LOAD_ALLOW_REMOTE=1`). This is a
  regression smoke, not a capacity proof.

## Monitoring (minimum viable, vendor-free)

Until an owner-chosen monitoring stack exists: container healthchecks,
readyz polling from the host, log tailing for 5xx and pool errors, and
the admin ops status endpoint. Suggested thresholds are under Health
above. Do not expose `/readyz` or metrics publicly to satisfy a tool.

## Owner gates still open

Backup destination/encryption/custody/retention, RPO/RTO targets,
monitoring vendor and alert routing, scheduler approval for outbox
flush and sweeps, trusted-proxy/client-IP design, staging origin and
DNS, VPS sizing proof under load, Google/Apple/Turnstile/Resend live
verification. Payment is last by owner decision and not implemented.

# Backend ops runbook

What exists, how to operate it, and which decisions are still the
owner's. Reconciled 2026-12-18 after production cutover; the single
status list for remaining gates is `docs/production-gates-status.md`.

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

Migrations run as the one-shot `migrate` service on every deploy (as
`siwa_migrator`), and backend waits for
`service_completed_successfully` before starting. The runner is
checksum-guarded, advisory-locked, and fails on lock contention instead of
queueing. Deploy order: backup, migrate, start backend, check `/readyz`
(migrations count, pool), then web. A failed migration must fail the
deploy visibly; never serve new code against an older schema. Rollback is
forward-fix or restore; there are no down migrations.

## Backup

Two artifacts, always as a pair: the PostgreSQL dump and the storage
volume (binaries). A database-only restore resurrects metadata rows
whose files are gone.

- Compose one-shot (existing): `--profile backup run --rm backup` writes
  a timestamped custom-format dump as `siwa_backup` to the backup volume.
- Canonical tooling lives in `scripts/ops/` (backup, verify, restore
  drill, health check, load test) with procedures in
  `docs/operations.md`. Do not add a second backup path.
- Daily encrypted off-VPS backup runs from `scripts/ops/backup-restic.sh`
  to Cloudflare R2 (owner-approved retention 30 daily + 12 weekly, RPO
  24 h, RTO target 4 h). Retention uses `restic forget --prune
  --group-by tags`: grouping by tags is required because the dump
  filename is timestamped and the container hostname changes on
  recreate, so default host+paths grouping would retain every snapshot,
  and `--prune` is what actually reclaims forgotten data. The monitor
  alerts when the backup success heartbeat is older than 26 hours.
  Live proof is done: the first fully scheduled 03:15 Africa/Cairo
  run succeeded for production and staging on 2026-12-18, the
  backup-absence alert fired and recovered live, and the restore
  drill passed live (2026-12-17, fingerprint match, RTO 3 s against
  the 4 h target).

## Restore

- Verify first with `scripts/ops/verify-backup.sh`; restore only into
  a disposable drill database with `scripts/ops/restore-drill.sh`
  (procedures in `docs/operations.md`). For the restic snapshot drill
  inside the backup container, use `scripts/ops/restore-rto-drill.sh`:
  it restores the latest tagged snapshot into a pre-created drill
  database owned by `siwa_backup`, compares the restored fingerprint
  against the snapshot fingerprint, prints `RESTORE_RTO_OK` with the
  measured seconds, and tolerates the known restic lchown ownership
  exit only when the dump and fingerprint files are present. After
  restore: run migrations,
  restore the storage archive into `STORAGE_ROOT`, start the backend,
  check `/readyz`, spot-check counts against the dump date.
- Rehearse this on staging before real data exists, and time it. The
  measured time is the only honest RTO input.
- Production restore is an owner-gated incident procedure, never a
  script default.

## Routine operations (admin endpoints, all audited)

- Email outbox: `GET /api/admin/ops/status`,
  `GET /api/admin/ops/email-outbox`, `POST .../flush`,
  `POST .../:id/retry`. Outbound calls are timeout-bounded (Resend 10 s,
  Turnstile 8 s); retries happen at the outbox layer with backoff and the
  row id as the provider idempotency key, never as blind in-request
  retries.
- Storage sweep: dry-run by default; deletion also requires
  `STORAGE_SWEEP_DELETE_ENABLED=true`. Review the dry-run plan first.
- Maintenance scheduler (opt-in, owner gate): `MAINTENANCE_ENABLED=true`
  starts a bounded tick (default every 6 h, first tick after one
  interval) that prunes expired `domain_events` (default retention 30 d,
  floor 7 d, batches of 1000, max 10 batches) and runs the storage sweep.
  It is disabled by default, so empty staging env changes nothing. The
  scheduled sweep stays dry-run unless `STORAGE_SWEEP_DELETE_ENABLED=true`
  is also set; enabling deletion is a separate owner decision after
  reviewing dry-run candidate counts. Pruning goes through the bounded
  SECURITY DEFINER function from migration 0008: `siwa_runtime` still has
  no direct DELETE on the append-only log. One advisory lock serializes
  ticks across replicas; each tick writes a counts-only
  `maintenance.tick_completed` audit row and shows in
  `GET /api/admin/ops/status` under `maintenance`. Tunables:
  `MAINTENANCE_INTERVAL_MS`, `MAINTENANCE_DOMAIN_EVENT_RETENTION_DAYS`,
  `MAINTENANCE_DOMAIN_EVENT_BATCH_SIZE`,
  `MAINTENANCE_DOMAIN_EVENT_MAX_BATCHES`,
  `MAINTENANCE_STORAGE_SWEEP_ENABLED`, `MAINTENANCE_STORAGE_SWEEP_LIMIT`.
- Load smoke: `scripts/ops/load-test.mjs` (bounded GET-only, staging
  allowlist; see `docs/operations.md`). A regression smoke, not a
  capacity proof.

## Monitoring

Live layers: container healthchecks, the compose `monitor` service
probing each stack every 5 minutes with Resend down/recovery email,
the GitHub Actions off-VPS probe every 15 minutes covering staging
on the same host, with production URLs blocked on workflow
permission (`docs/external-monitoring.md`), and the admin ops status
endpoint. Suggested thresholds are under Health above. Do not expose
`/readyz` or metrics publicly to satisfy a tool.

## Production cutover

Done on 2026-12-18: production is a separate Dokploy stack with
manual deploy (autodeploy off), its own database, storage, monitor,
and backup, serving https://siwapalace.com and www over HTTPS with
PremiumDNS untouched. `docs/cutover-runbook.md` stays as the
historical procedure and rollback reference; nothing in it runs
automatically.

## Owner gates still open

Google OAuth branding verification (not started), Dokploy staging
patch whole-file removal (deletion-gated, compare with the repo
compose file first), real launch content and photography, final
email design approval, human translation review, Shali image rights,
enabling the maintenance scheduler (and separately its storage
deletion), trusted-proxy/client-IP design, payment activation
(manual Tab Semi Auto deployed, not activated; programmatic Tab is a
documented NO-GO and the inquiry draft is unsent), and deleting the
old Supabase, Lovable, and Vercel services after 30 days of stable
monitored production. Apple sign-in stays stopped by owner decision.
Backup destination, retention, RPO/RTO, monitoring, VPS sizing,
Google sign-in, Turnstile, and Resend are verified live and are no
longer gates.

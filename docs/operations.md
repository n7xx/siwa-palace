# Operations: backup, restore, monitoring, load

Tooling in `scripts/ops/`. Nothing in this document purchases anything,
changes DNS, or touches production data. Items marked **owner gate** need
an explicit owner decision before they are switched on.

## What exists now

| Tool                            | Purpose                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/ops/backup.sh`         | Timestamped `pg_dump` (SELECT-only `siwa_backup` role) plus optional storage archive, sha256 manifest, optional age/gpg encryption, opt-in retention pruning of its own directories only.                                                                                                                                                                                                    |
| `scripts/ops/verify-backup.sh`  | Refuses incomplete backups (no manifest), checks every hash and size, checks the dump is readable by `pg_restore`.                                                                                                                                                                                                                                                                           |
| `scripts/ops/restore-drill.sh`  | Restores into a disposable database whose name must end in `_drill` or `_restore_test`, refuses non-empty targets by default, prints exact per-table row counts and `restore_seconds` for RTO tracking. With `EXPECTED_FINGERPRINT_FILE` set, the restored database must also match the source fingerprint exactly or the drill fails.                                                       |
| `scripts/ops/db-fingerprint.sh` | Read-only per-table row counts plus SHA-256 row checksums for ETL/restore/cutover verification; `--compare` or `EXPECTED_FILE` exits non-zero on any count, checksum, or table-set mismatch, and shape-validates both files first: a duplicate table, malformed checksum, or negative/non-canonical row count fails even if identical on both sides. Counts and hashes only, never row data. |
| `scripts/ops/health-check.mjs`  | External probe of public URLs, JSON output, TLS expiry warning, non-zero exit on failure. No credentials, no bodies printed.                                                                                                                                                                                                                                                                 |
| `scripts/ops/load-test.mjs`     | Bounded GET-only load test. Staging/localhost allowlist, hard caps (concurrency 50, requests 2000), p50/p95/p99 and error-rate thresholds. Production refused unless `LOAD_ALLOW_PRODUCTION=1` for a planned window.                                                                                                                                                                         |

Tests: `node --test scripts/ops/ops.test.mjs` (guard rails, percentiles,
manifest tamper detection, dry runs). The shell tools need `pg_dump`,
`pg_restore`, and `psql` from PostgreSQL 18, so run them inside the
`postgres:18-alpine` image or on a host with those tools; the compose
`backup` profile already provides that image on the data network.

## Backup procedure (staging and production)

1. Run `backup.sh` with `BACKUP_DATABASE_URL` for the `siwa_backup`
   role, `BACKUP_DIR` on a volume with room, and `STORAGE_DIR` pointing
   at the private storage volume. A backup without the storage archive
   restores rows that reference missing files, so treat the pair as one
   backup.
2. Run `verify-backup.sh` on the result. A backup that has not been
   verified is a hope, not a backup.
3. The live path copies off the VPS automatically: the daily encrypted
   restic backup to Cloudflare R2 (`scripts/ops/backup-restic.sh`) runs
   at 03:15 Africa/Cairo for both staging and production, with
   owner-approved retention of 30 daily and 12 weekly snapshots, RPO
   24 hours, and an RTO target of 4 hours. The first fully scheduled
   03:15 run and the backup-absence alert are proven live
   (2026-12-18); see `docs/production-gates-status.md`.
4. Encryption keys and credentials live only in Dokploy environment
   configuration, never in Git. A manual backup that leaves the host
   must be encrypted first (`BACKUP_AGE_RECIPIENT` preferred).

## Restore drill (monthly, and before any cutover)

1. Create a disposable database named e.g. `siwa_restore_test` on a
   PostgreSQL 18 cluster that is not production.
2. Decrypt the backup copy if encrypted, into a temporary directory.
3. `BACKUP_DIR_PATH=... RESTORE_DATABASE_URL=... scripts/ops/restore-drill.sh`
4. Compare the printed per-table row counts with the counts recorded at
   backup time, and record `restore_seconds` as the current RTO
   evidence. A drill that has not run in 30 days means RTO is unknown.
   For a mechanical check instead of eyeballing counts, capture
   `db-fingerprint.sh` output from the source under a write freeze
   before the backup and pass it as `EXPECTED_FINGERPRINT_FILE` to
   the drill: exact counts and row checksums must match table for
   table. The production sequence, DNS TTL 300 preparation, smoke
   list, and rollback triggers live in `docs/cutover-runbook.md`.
5. Drop the drill database afterwards (operator step; the script never
   drops anything).

Role and grant restoration is rehearsed through
`backend/db/bootstrap-roles.sql` plus migrations, because the drill
restores with `--no-owner --no-privileges` on purpose.

## Monitoring

- The compose `monitor` service runs `health-check.mjs --watch` every
  5 minutes (`HEALTH_INTERVAL_MS=300000`) in its own image, probing
  its own stack's public URLs (staging and production each run one).
  Compose passes `ALERT_EMAIL_TO` (defaulting to
  the owner), `ALERT_STATE_FILE` on the `monitor-state` volume, and the
  existing `RESEND_API_KEY`/`EMAIL_FROM`, so alerts email the owner via
  Resend only on the down transition, once an hour while still down,
  and on recovery. Because the monitor shares the VPS, the GitHub
  Actions off-VPS probe (`docs/external-monitoring.md`) covers
  whole-host loss and probes production and staging through the
  health-check script defaults; see that document.
- Synthetic admin verification: `synthetic-admin-check.mjs` with an
  operator-provided `ADMIN_SESSION_COOKIE` proves the admin email
  outbox log answers on staging, printing only status and row count,
  never the cookie or message contents.
- Watch on the host: disk usage (backups and Docker images grow),
  container restarts and health, RAM/CPU on the KVM 1, TLS expiry
  (the health check warns 14 days out, and warns `tls_check_failed`
  instead of staying silent when it cannot read the certificate), email outbox failures, and
  backup age (alert when the newest verified backup is older than the
  RPO). Log rotation is set in `docker-compose.staging.yml`
  (json-file, 10 MB x 3 per service) so container logs cannot fill the
  disk silently.
- The backend `/healthz` and `/readyz` stay private to the container
  networks; external monitoring uses public URLs only.

## Load testing on staging

```sh
LOAD_CONCURRENCY=10 LOAD_REQUESTS=200 node scripts/ops/load-test.mjs
LOAD_CONCURRENCY=25 LOAD_REQUESTS=500 node scripts/ops/load-test.mjs
```

Raise concurrency in steps, watch host CPU/RAM and container health
during the run, and record p95/error rate per step. Output includes a
per-path breakdown and status counts, so a slow SSR page cannot hide
inside a fast API average (or the reverse). The verdict enforces the
error-rate and p95 thresholds overall AND per path, naming each failing
path in `failures`. Targets are origin-only (no credentials, base path,
or query); `LOAD_ALLOW_PRODUCTION=1` unlocks only `siwapalace.com` and
`www.siwapalace.com`, never an arbitrary hostname. Response bodies are
read under a byte cap (`LOAD_MAX_RESPONSE_BYTES`, default 2 MB) and an
oversized body is cancelled and counted as `response_too_large` instead
of being buffered.

## Email delivery audit (bounce / complaint)

Auth mail (verification, reset, change-email), booking mail, and staff
invitation mail all audit the provider message id, never the token.
`parseProviderEmailEvent` + `EmailOutboxDispatcher.recordProviderEvent`
in `backend/src/email.ts` turn a verified provider event
(delivered / delivery_delayed / bounced / complained / failed) into an
idempotent `audit_events` row; bounce, complaint, and failure move a
sent outbox row to `failed` with a sanitized `provider_*` last_error so
admin retry sees the truth. Recipient addresses and raw provider
messages are dropped during parsing. The signed webhook route is
`POST /api/webhooks/resend` (proxied by the web tier, Svix headers
forwarded only to this route): it verifies the Svix signature over the
raw body with a 5-minute replay window, acks and ignores unknown event
types, and fails closed with 503 when `RESEND_WEBHOOK_SECRET` is not
set. The Resend endpoint and signing secret are configured live and a
real bounce is recorded through the signed route, so this gate is
done; see `docs/production-gates-status.md`.

Stepped evidence from 2026-12-17 (external client, staging on main
`01634c7`, paths `/`, `/book`, `/api/public/rooms`, `/api/public/site`):
concurrency 10, 200 requests, 0 errors, 13 req/s, p50 731 ms,
p95 1100 ms, pass. Concurrency 25, 400 requests, 0 errors,
11.5 req/s, p50 2141 ms, p95 2574 ms, fail on the 2000 ms p95
threshold. Per-path latencies were uniform (p50 656 to 764 ms at
concurrency 10) with a 475 ms floor, so this run cannot separate
client network/proxy latency from server time, and host CPU/RAM was
not observed during the run. It proves zero 5xx under bounded read
load; it does not prove or disprove KVM 1 production sizing. The
next stepped run must watch host metrics and use a client path with
a known latency floor. That trusted run is now done: the manual
GitHub Actions load workflow ran stepped at concurrency 1, 10, and 25
with zero errors (concurrency 25 p95 605 ms) and the KVM 1 verdict is
stay for launch, with host CPU and RAM watched while both stacks
share the host. Booking write concurrency (last-room race) is covered
by backend tests and the U15A staging checks, not by this read-only
tool.

## Still open

- Google OAuth branding verification: the app is In production, but
  the console notice says branding needs verification before it can
  be shown to users. Verification is not started.
- Dokploy staging compose patch: the healthcheck-disable lines are
  removed and staging runs the real healthcheck, but the patch file
  itself still exists. Compare it with the repo compose file before
  any whole-patch removal, which stays deletion-gated.
- Owner inputs: real launch content and photography from the
  dashboard, final email design approval, human review of machine
  translations, and source and rights for the local Shali image,
  which stays labeled illustrative.
- Stability monitoring while both stacks share the KVM 1 host, and
  deleting the old Supabase, Lovable, and Vercel services only after
  production is stable and monitored for 30 days, under the
  conditional approval already recorded.
- Payment activation is not started. Programmatic Tab integration is
  a documented NO-GO; the manual Tab Semi Auto staff flow is deployed
  but not activated, and the official inquiry draft to Tab is unsent,
  awaiting the owner. Apple sign-in stays stopped by owner decision.

## Source exposure and edge 502 page

Production browser bundles are minified, source maps are disabled, direct `.map` probes return a generic 404, and implementation/source-map response headers are stripped. Browser-delivered HTML, CSS, and JavaScript cannot be made invisible in DevTools; therefore no secret, credential, private endpoint, or authorization decision may live in client code. Security depends on server-side authorization and keeping secrets server-side, not on hiding downloaded code.

`public/502.html` is the self-contained Siwan/Amazigh error page. The app serves the same design for SSR failures. If the whole web container is unavailable, Traefik/Dokploy must be configured at the edge to use this static page for 502/503/504; application code cannot respond while its container is down.

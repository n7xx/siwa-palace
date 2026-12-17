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

## Backup procedure (staging today, production later)

1. Run `backup.sh` with `BACKUP_DATABASE_URL` for the `siwa_backup`
   role, `BACKUP_DIR` on a volume with room, and `STORAGE_DIR` pointing
   at the private storage volume. A backup without the storage archive
   restores rows that reference missing files, so treat the pair as one
   backup.
2. Run `verify-backup.sh` on the result. A backup that has not been
   verified is a hope, not a backup.
3. Copy the verified directory off the VPS. **Owner gate:** the external
   destination (object storage, another host, owner machine) and its
   cost. Until that is decided, backups on the same VPS only protect
   against application mistakes, not host loss.
4. Encryption: set `BACKUP_AGE_RECIPIENT` (preferred) before any backup
   leaves the host. **Owner gate:** who holds the private key and where.
   The private key never lives on the VPS or in Git.

Suggested schedule once the external destination exists: daily backup,
14 daily + 8 weekly retention, prune only with `BACKUP_PRUNE=1` after
the off-host copy is confirmed. Proposed targets, **owner gate** to
confirm: RPO 24 h (daily backup) or better with more frequent dumps,
RTO measured by the drill below rather than assumed.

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
  5 minutes (`HEALTH_INTERVAL_MS=300000`) in its own image, probing the
  public staging URLs. Compose passes `ALERT_EMAIL_TO` (defaulting to
  the owner), `ALERT_STATE_FILE` on the `monitor-state` volume, and the
  existing `RESEND_API_KEY`/`EMAIL_FROM`, so alerts email the owner via
  Resend only on the down transition, once an hour while still down,
  and on recovery. Because the monitor shares the VPS, an additional
  off-VPS probe is still needed to alert on whole-host loss.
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
types, and fails closed with 503 until the owner creates the Resend
endpoint pointing at `https://<host>/api/webhooks/resend` and sets
`RESEND_WEBHOOK_SECRET` to its `whsec_` signing secret. Until then no
bounce is recorded live.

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
a known latency floor. The KVM 1
(1 vCPU, 4 GB) is not proven for production until a stepped run like
this passes at the expected launch traffic with headroom; booking
write concurrency (last-room race) is covered by backend tests and the
U15A staging checks, not by this read-only tool.

## Still open

- Trusted load evidence at expected launch traffic with host CPU/RAM
  observed; the stepped staging run above is not KVM 1 sizing proof.
- Live Resend webhook proof: create the provider endpoint and set
  `RESEND_WEBHOOK_SECRET` in Dokploy, then record a real bounce or
  complaint against its `email_outbox` row. The signed route and audit
  core are merged; provider configuration is the remaining owner step.
- Live invitation, verification, retry, and bounce evidence in Admin
  Emails. Auth and invitation direct sends now write token-free
  `email_outbox` audit rows, but staging delivery proof is separate.
- Lighthouse measurement above 99 in every category; image and bundle
  guards are in place, but no current Chrome measurement proves it.
- Production cutover execution and first-hour watch after the gates in
  `docs/cutover-runbook.md` pass. Backup scheduling, restore proof,
  on-host monitoring, and off-VPS uptime probing are already live on
  staging and must be repointed or rechecked for production hostnames.

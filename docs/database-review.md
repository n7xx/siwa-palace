# Database review (backend, PostgreSQL 18)

Scope: `backend/migrations/0001` to `0007`, `backend/src/db/`, and every
query in `backend/src/`. Reviewed 2026-12-16 against main `43430fb`.

## Migrations

- Forward-only SQL files, one transaction per file, session advisory lock,
  SHA-256 checksum recorded in `schema_migrations`; a changed checksum
  aborts the run. This is sound and unchanged in shape.
- Hardening added: file names must be `NNNN_name.sql` with unique prefixes
  (a stray `.sql` file can no longer become a migration), advisory-lock
  acquisition is bounded to 10 s, and each migration transaction sets
  `lock_timeout = 5s` so DDL fails visibly instead of queueing behind
  application traffic. `statement_timeout` is disabled inside migrations
  because a legitimate index build may exceed the runtime budget.
- Consequence: `CREATE INDEX` in a migration takes a write lock for its
  duration. Fine at current (pre-production) table sizes. On a grown
  production table, add indexes with `CREATE INDEX CONCURRENTLY` in a
  separately reviewed operator step, then record the migration as applied
  only through the normal runner with an `IF NOT EXISTS` statement.
- NOT VALID constraints from 0004/0005 still need validation after data
  cleanup on the real database (`ALTER TABLE ... VALIDATE CONSTRAINT`).
  They bind every new write meanwhile. Owner/operator step, not code.
- Rollback is forward-fix. There are no down migrations; restore from
  backup is the only way back after writes (see ops-runbook.md).

## Indexes (migration 0007)

Every list/projection query was matched to existing indexes. Gaps fixed:
public projections (published/visible/active + sort order), physical-room
availability joins, account reservations (`guest_user_id, check_in DESC`),
room date lookups, newest-first admin lists (payments, contact messages,
invitations, storage objects, email outbox), live reauth grants, per-user
sessions, and age-based cleanup sweeps (captcha tokens, rate-limit
windows, verification rows). Already covered and left alone: reservation
category/date and status queues, outbox due-claims, domain-event replay,
account `(user_id, provider_id)` unique, audit actor/action.

Verify on staging after migrating, with real row counts:

```sql
SELECT indexrelname, idx_scan FROM pg_stat_user_indexes
 WHERE schemaname = 'public' ORDER BY idx_scan;
```

An index with `idx_scan = 0` after representative traffic is a removal
candidate in a later migration, not before.

## N+1 and bounded queries

- No query-in-loop N+1 was found in `backend/src`. The one looped query
  (localized category-name duplicate check in admin-crud) is bounded by
  the locale count (zod caps it at 50) and runs on admin writes only.
- Public projections were unbounded; they now carry hard LIMIT caps
  (`PUBLIC_*_LIMIT` in `routes/public.ts`, 200 to 1000 by resource).
- All list endpoints share `src/pagination.ts`: limit default 50, cap 100,
  offset cap 1,000,000, hostile inputs clamped. `/api/me/reservations`
  gained pagination plus `total`/`hasMore` (default page unchanged).
  Email-outbox listing previously had an unbounded offset; now capped.
- Dashboard summary is two aggregate queries with subselect counts; at
  hotel scale this is fine and index-supported. Revisit only if
  `pg_stat_statements` shows it hot.
- Availability is one set-based query across all active categories over
  at most 366 nights (the 365-night visitor horizon plus one), with each
  source table scanned once for window-overlapping rows instead of
  correlated subqueries per night; the all-categories response is also
  bounded by the public category cap. Booking writes serialize per
  category with advisory transaction locks inside one transaction (hold,
  reservation, audit, outbox commit together).

## Pooling and timeouts

Runtime pool (`src/db/index.ts`, env-tunable, see `backend/.env.example`):
max 8, connect timeout 5 s, idle timeout 30 s, `maxUses` 7500,
`lock_timeout` 5 s, `statement_timeout` 15 s, client `query_timeout`
20 s, `idle_in_transaction_session_timeout` 30 s, `application_name`
set for `pg_stat_activity` attribution. An idle-client error handler
prevents a database restart from crashing the process via an unhandled
pool error. The SSE LISTEN client occupies one pool slot for the life
of the process, so usable query concurrency is max - 1 while any
realtime client is connected.

Sizing rule (corrected in the Gate C audit): the previous default of
10 saturated the `siwa_runtime` CONNECTION LIMIT 20 exactly during a
two-instance rolling restart (2 x 10 = 20), so the next connection
was refused by PostgreSQL instead of queueing in the pool, and
`DB_POOL_MAX` was allowed up to 50, far past the role limit. The
default is now 8 and `loadConfig` caps `DB_POOL_MAX` at 9
(2 x 9 = 18, leaving headroom); raising the cap requires raising the
role limit in `bootstrap-roles.sql` first, in the same change. Lock
waits are bounded at 5 s (`DB_LOCK_TIMEOUT_MS`, validated below the
statement timeout) so a writer queued behind another transaction
fails visibly instead of pinning its pool slot for the full statement
budget. The migration runner uses its own 2-connection pool with
timeouts disabled (bounded instead by the runner's lock timeouts
above).

Watch in production: `/readyz` pool `waiting > 0` sustained, and
`pg_stat_activity` rows with `wait_event_type = 'Lock'` or
`state = 'idle in transaction'`.

## Transactions

Checked: booking create/convert/cancel/reschedule, invitation accept,
bootstrap claim, email retry/flush claim (SKIP LOCKED), storage sweep,
admin CRUD writes with audit. All multi-write paths run in one
transaction on one client with rollback on error; idempotency keys plus
payload fingerprints make retries safe. The new idle-in-transaction
timeout is the backstop for a client that dies mid-transaction.

## Follow-up review 2026-12-17 (migration 0009)

Re-audited every query shape in `backend/src/` against migrations 0001 to
0008 after the availability, maintenance, and email-outbox work landed.
Verified covered, left alone: availability overlap scans (category/date,
hold partial-active, block room/date indexes), email outbox claim
(`status, next_attempt_at` narrows to due rows; only that due set is sorted
by `created_at`), domain-event replay (`audience, id`), sessions
(`user_id, expires_at` plus token unique), admin newest-first lists
(payments, invitations, storage objects, email outbox), audit events (PK
descending), and all cleanup sweeps. No query-in-loop N+1 and no unbounded
list endpoint was found; every list still goes through `src/pagination.ts`
or a hard public cap. The storage sweep deliberately loads all object keys
and references to decide orphans safely; that scan is unbounded by design,
admin/maintenance only, and bounded in what it may delete, so it stays.

Gap found and fixed in migration 0009: the staff reservation queue
(`GET /api/admin/reservations`) orders by `check_in DESC, created_at DESC,
id DESC`, optionally filtered by one status, and no index provided that
ordering. Verified on PostgreSQL 18 seeded with 60,000 reservations and the
pre-0009 index set: the unfiltered shape was a sequential scan plus a full
sort, and the status-filtered shape an incremental sort over the whole
status set. Migration 0009 adds `reservations_admin_list_idx`
(`check_in DESC, created_at DESC, id DESC`) and
`reservations_status_admin_list_idx` (same ordering led by `status`); both
shapes then plan as a plain index scan with no sort node. Reservations are
the table that grows without bound in normal operation, which is why this
list was worth two ordering indexes at hotel write volume.

Known and deliberately not indexed yet at that review: contact-message
queue ordering and the admin users list. Both were closed in the Gate C
audit below (migration 0010) rather than left to staging evidence,
because the users table grows with every registered guest and the
contact queue is a staff daily surface. The NOT VALID constraint
validation and the staging `idx_scan` check from the first review
remain operator steps.

## Gate C audit 2026-12-17 (migration 0010, pooling, ETL gate)

Re-audited indexes, pooling, and transaction bounds against main
`a73b9a5` (PR 82), and added the missing ETL/cutover verification
tooling. Findings and fixes:

- Indexes: migration 0010 adds exact-ordering indexes for the contact
  queue (`created_at DESC, id DESC`, plus the status-led shape) and
  the admin users list (`"user" (created_at DESC, id)`), dropping the
  two superseded contact indexes. The 0007 contact index was
  `(created_at DESC, id ASC)`, which cannot produce `(DESC, DESC)`
  order, so the queue paid an incremental sort on every page.
- Deterministic pagination: payments, invitations, users, email
  outbox, and storage lists ordered by `created_at DESC` alone, so
  rows sharing a timestamp could repeat or vanish across pages. They
  now tie-break on `id`, matching the existing `(created_at DESC, id)`
  indexes, so no additional index was needed. The email claim query
  orders by `created_at, id` for the same reason.
- Pooling: default and cap corrected as described under Pooling
  above; `lock_timeout` added. No unbounded transaction was found:
  every multi-write path runs on one client with rollback on error,
  no external call (provider send, Turnstile) happens inside a
  transaction, and statement/query/idle-in-transaction/lock timeouts
  now bound every wait. The storage sweep full scan remains the one
  deliberate unbounded read (admin/maintenance only, bounded in what
  it may delete).
- ETL verification: `scripts/ops/db-fingerprint.sh` produces exact
  per-table row counts plus a SHA-256 multiset hash of every row
  (read-only session, pinned formatting), and `--compare` /
  `EXPECTED_FILE` fails on any count, checksum, or table-set
  difference. `restore-drill.sh` accepts `EXPECTED_FINGERPRINT_FILE`
  and fails the drill on mismatch, which is the rollback gate in
  `docs/cutover-runbook.md`. Counts/checksums only in output, never
  row data. Not yet exercised against a live database from this
  audit environment (no PostgreSQL client available); the compare
  and guard-rail paths are covered by `scripts/ops/ops.test.mjs`,
  and the first staging restore drill must run it for real.

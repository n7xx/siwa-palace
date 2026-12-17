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
max 10, connect timeout 5 s, idle timeout 30 s, `maxUses` 7500,
`statement_timeout` 15 s, client `query_timeout` 20 s,
`idle_in_transaction_session_timeout` 30 s, `application_name` set for
`pg_stat_activity` attribution. An idle-client error handler prevents a
database restart from crashing the process via an unhandled pool error.

Sizing rule: pool max must stay below the `siwa_runtime` connection
limit (20) with room for the SSE LISTEN client, operator sessions, and a
second instance during rolling restart. Raising `DB_POOL_MAX` without
raising the role limit moves the queue into PostgreSQL. The migration
runner uses its own 2-connection pool with timeouts disabled (bounded
instead by the runner's lock timeouts above).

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

Known and deliberately not indexed yet: contact-message queue ordering
(`created_at DESC, id DESC`, optional status) is only presorted by the
existing indexes, so it pays an incremental sort over the filtered set;
admin users list orders by `"user".created_at` with no index. Both tables
are small and slow-growing next to reservations; revisit with
`pg_stat_user_indexes` / `pg_stat_statements` evidence from staging instead
of adding speculative indexes. The NOT VALID constraint validation and the
staging `idx_scan` check from the first review remain operator steps.

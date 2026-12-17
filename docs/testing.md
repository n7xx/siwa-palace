# Testing map (backend and dashboard)

## What runs today

Backend (`cd backend && npm test`): Node test runner, one disposable
PostgreSQL 18 cluster per test file (binaries via `TEST_PG_BIN`, or an
external database via `TEST_DATABASE_URL` / `TEST_BOOKING_DATABASE_URL`).
`TEST_TMP_ROOT` relocates the disposable clusters (default `/tmp`) when
`/tmp` is small or shared.
No mocks for the database: migrations, constraints, triggers, roles, and
concurrency are exercised for real.

| File                                                    | Covers                                                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `test/backend.test.ts`                                  | health/readiness, origin guard, public projections, auth lifecycle, bootstrap/invitations, guards                                                |
| `test/booking.test.ts`                                  | quote/availability, holds, idempotent creation, oversell concurrency, cancel rules, staff queues pagination                                      |
| `test/booking-unit.test.ts`                             | pricing, seasonal rates, fingerprints, transitions                                                                                               |
| `test/platform.test.ts`                                 | admin CRUD, dashboard authorization, payments ledger rules, storage, SSE, DB roles                                                               |
| `test/ops.test.ts` / `ops-unit.test.ts`                 | email outbox, Turnstile wiring, storage sweep, Resend adapter                                                                                    |
| `test/maintenance.test.ts` / `maintenance-unit.test.ts` | opt-in maintenance scheduler: bounded domain_events pruning, advisory lock, dry-run sweep, runtime role limits                                   |
| `test/config.test.ts` / `u15a-blockers.test.ts`         | fail-closed config, staging Turnstile dummy rules, validation details                                                                            |
| `test/hardening.test.ts`                                | pagination bounds, pool/timeout config, migration-file validation, security headers, request-id, 413, readyz timeout, SSE cap, graceful shutdown |

Frontend (`bun run test`): Vitest suite for components, booking logic,
and the API client contracts.

## Gaps and how to close them

- Dashboard UI has no browser E2E yet. The backend dashboard/admin
  endpoints are integration-tested; the React dashboard still reads
  Supabase until cutover, so browser E2E belongs with the cutover change
  per surface (Playwright against staging, seeded admin/staff/guest).
- Load: `scripts/ops/load-test.mjs` is a bounded read-only smoke.
  Capacity proof needs the staging stack plus a real load tool and the
  acceptance numbers in the migration plan (concurrent last-room,
  p95 budgets) measured on the VPS size.
- Backup/restore rehearsal is scripted (`scripts/ops/`, tested by
  `scripts/ops/ops.test.mjs`) but must be run and timed on staging; a script
  that has never restored anything is not evidence.
- CI does not run on GitHub yet (workflow-permission blocker,
  docs/ci.md). Until it lands, the local commands in docs/ci.md are the
  gate, run before every merge.

## Rules

Tests before merge; a red suite blocks the merge, no exceptions for
"unrelated" failures without a written reason in the PR. New endpoints
ship with authorization tests (anonymous, guest, staff, admin) and a
bounded-pagination test. New migrations ship with an index/constraint
assertion. Never test against production or real guest data.

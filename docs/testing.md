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
| `test/email-design.test.ts` / `email-webhook.test.ts`   | branded email rendering and Resend delivery/bounce webhook handling                                                                              |
| `test/payments-unit.test.ts`                            | manual payment ledger rules, expiry, and confirmation guards                                                                                     |
| `test/exchange-rates-unit.test.ts`                      | currency conversion and rate handling                                                                                                            |
| `test/maintenance.test.ts` / `maintenance-unit.test.ts` | opt-in maintenance scheduler: bounded domain_events pruning, advisory lock, dry-run sweep, runtime role limits                                   |
| `test/config.test.ts` / `u15a-blockers.test.ts`         | fail-closed config, staging Turnstile dummy rules, validation details                                                                            |
| `test/hardening.test.ts`                                | pagination bounds, pool/timeout config, migration-file validation, security headers, request-id, 413, readyz timeout, SSE cap, graceful shutdown |

Frontend (`bun run test`): Vitest suite for components, booking logic,
dashboard surfaces, and the API client contracts. The dashboard talks to
the backend API only; Supabase code was removed from the repository and
production cutover completed on 2026-12-18.

CI runs on GitHub for every pull request and push to `main`
(`.github/workflows/ci.yml`, jobs `verify` and `backend`, see
docs/ci.md). Branch protection requires those checks before merge.

## Evidence already gathered

- Load: bounded runs at concurrency 1, 10, and 25 finished with zero
  errors on the production-sized VPS (Hostinger KVM 1), which was judged
  sufficient for launch. Re-run after material traffic or schema changes.
- Backup/restore: encrypted backups to Cloudflare R2 run on schedule
  (first scheduled run verified 2026-12-18 03:15 Africa/Cairo on staging
  and production) and a restore drill has succeeded. Keep rehearsing
  restores on staging; a backup that has never restored is not evidence.
- Production PageSpeed measured 100 in Performance, Accessibility, Best
  Practices, and SEO on mobile and desktop on 2026-12-18.

## Remaining gaps

- Dashboard UI still has no automated browser E2E suite. Backend
  dashboard/admin endpoints are integration-tested and the dashboard was
  exercised live with an admin account, but a Playwright suite against
  staging (seeded admin/staff/guest) remains the open item.
- Provider failure tests are partial: Resend webhook and outbox retry
  paths are covered, while live Google/Turnstile failure modes are only
  verified manually.
- Load evidence is launch-scale only; repeat with representative data
  volume before relying on it for growth decisions.

## Rules

Tests before merge; a red suite blocks the merge, no exceptions for
"unrelated" failures without a written reason in the PR. New endpoints
ship with authorization tests (anonymous, guest, staff, admin) and a
bounded-pagination test. New migrations ship with an index/constraint
assertion. Never test against production or real guest data.

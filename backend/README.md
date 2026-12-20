# Siwa Palace Backend (Phase 3 integration)

Independent Fastify + TypeScript backend. The frontend talks only to this
service; it owns identity (Better Auth), authorization, and PostgreSQL 18
access through `DATABASE_URL`. No Supabase, no Lovable, no hosted auth.

Status and open gates: [docs/PHASE3_BACKEND_STATUS.md](docs/PHASE3_BACKEND_STATUS.md).
Operations: [../docs/ops-runbook.md](../docs/ops-runbook.md) (health,
logging, backup/restore scripts, monitoring, owner gates).
Database: [../docs/database-review.md](../docs/database-review.md).
Security: [../docs/security-hardening.md](../docs/security-hardening.md).
Testing: [../docs/testing.md](../docs/testing.md).
Architecture: [../docs/adr/0001-independent-backend.md](../docs/adr/0001-independent-backend.md).

## Run locally

```sh
cp .env.example .env   # fill real values locally; never commit .env
npm install
npm run migrate        # applies migrations/*.sql, seeds bootstrap hash if set
npm run dev            # listens on HOST:PORT (default 127.0.0.1:3001)
```

Required environment: `DATABASE_URL`, `BETTER_AUTH_SECRET` (32+ chars),
`APP_ORIGIN`. Optional: `GOOGLE_CLIENT_ID/SECRET`, `APPLE_CLIENT_ID/SECRET`
(both of a pair or neither), `BOOTSTRAP_TOKEN_SHA256`, `STORAGE_ROOT`,
`STORAGE_SIGNING_SECRET`. See `.env.example`. Configuration fails closed:
missing/short secrets, an http origin in production, or a production
`DATABASE_URL` that is not the DML-only `siwa_runtime` role refuse startup.
Migrations use `MIGRATION_DATABASE_URL` as `siwa_migrator` only.

## Production image

`Dockerfile` builds a multi-stage, non-root image (compiled `dist/`,
production dependencies, `migrations/`) whose default command starts the
API on `HOST:PORT` (image default `0.0.0.0:3001`, healthcheck on
`/healthz`). Configuration is runtime environment only; never pass a
secret as a build argument. Migrations are an explicit operator step
(`node dist/migrate.js` in the image), never automatic on boot. The web
tier reaches this service only through the same-origin `/api` proxy
(`src/lib/api/proxy.server.ts` in the frontend); `/healthz` and `/readyz`
stay private to the container network.

## Verify

```sh
npm run typecheck
npm test   # config unit tests + integration tests on a disposable
           # PostgreSQL 18 cluster (TEST_PG_BIN / TEST_DATABASE_URL override)
```

## Shape

- `src/config.ts` — fail-closed environment validation, no secret defaults.
- `src/auth.ts` — Better Auth: email/password, optional Google/Apple,
  cookie cache disabled, no trusted providers, no implicit linking,
  explicit link only via reauth grant, verified provider email required.
- `src/identity.ts` — server-session identity, fresh `user_roles` read per
  request, default-deny guards, hashed single-use reauth grants, audit,
  PostgreSQL rate-limit store.
- `src/app.ts` — API boundary: origin guard, forwarding-header stripping,
  `/healthz`, `/readyz`, `/api/auth/*`, explicit 404 for anything else.
- `src/booking.ts` — booking domain service: server pricing, per-night
  availability, persistent holds, reservation creation, guest lookup/cancel.
- `src/storage.ts` — private filesystem storage: streamed admin uploads with
  magic-byte checks, metadata in PostgreSQL, HMAC signed URLs (max 5 min).
- `src/events.ts` — SSE hub over the `domain_events` log (pg_notify wakeup,
  Last-Event-ID replay, heartbeat revalidation for staff/admin streams).
- `src/maintenance.ts` — opt-in maintenance scheduler (disabled unless
  `MAINTENANCE_ENABLED=true`): bounded `domain_events` pruning via the
  migration-0008 definer function plus the storage sweep, dry-run unless
  `STORAGE_SWEEP_DELETE_ENABLED` is also true. Advisory-locked, audited.
- `src/routes/` — public projections, booking, account, admin/staff,
  admin CRUD, storage, events.
- `migrations/` — forward-only SQL with checksums: identity/roles,
  domain tables ported from the previous schema, ops tables, booking
  holds/idempotency (`0004_booking.sql`), storage/SSE/DB-role separation
  (`0005_storage_events_roles.sql`), inventory guards (`0006`), query
  indexes (`0007`, `0009`, `0010`), bounded maintenance pruning
  (`0008`). Pool/timeout budgets are env-tunable (`DB_POOL_MAX`
  default 8, cap 9 against the runtime role connection limit,
  `DB_STATEMENT_TIMEOUT_MS`, `DB_QUERY_TIMEOUT_MS`,
  `DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`, `DB_LOCK_TIMEOUT_MS`,
  `LOG_LEVEL`).
- Ops tooling (backup/restore/health/load) lives in `../scripts/ops/`
  with procedures in `../docs/operations.md`.
- `db/bootstrap-roles.sql` — one-time superuser bootstrap for the
  migrator/runtime/backup LOGIN roles and ownership transfer.
- `src/db/schema.ts` — Drizzle schema for auth + API-queried tables.

## Security invariants

- Roles (`admin`/`staff`) live only in `user_roles`; provider claims and
  client headers are never trusted. Guests have no role row.
- Privileged/sensitive actions require a verified email; admin actions and
  provider linking additionally require a short-lived reauth grant.
- Session/role revocation is immediate (no cookie cache, fresh role read).
- Sudo Mode is a session-bound ten-minute `user-management` elevation
  for non-admin targets only; admin-on-admin actions and permanent
  deletion always need separate fresh bound reauth. User deletion is
  a 30-day trash with restore and trash-only permanent delete
  (`docs/user-management-security.md`). Admin passkey step-up
  (0043) mints the same bound reauth grants as password/Google,
  including `open_sudo`; the plugin sign-in endpoints stay
  unreachable (`docs/passkey-stepup.md`).
- Invitation/bootstrap/reauth tokens are stored only as SHA-256 hashes.
- Public endpoints expose published/visible/active projections only.
- Contact and public booking/hold creation fail closed until a captcha
  verifier is configured; captcha tokens are single-use.
- Booking prices are computed from database rows only; client price, status,
  source, and room assignment are rejected on the public route. Inventory
  mutations serialize per category inside one transaction, and creation is
  idempotent by `clientRequestId` plus a payload fingerprint (same payload
  replays, different payload is a 409).

## Booking API

- `POST /api/public/quote` — server price breakdown (USD minor units only,
  seasonal rates, tax, service fee, deposit) plus sellable room count.
- `GET /api/public/availability?from=YYYY-MM-DD&to=YYYY-MM-DD[&categoryId=]`
  — per-night available-room counts per active category (range max 366
  nights, one set-based query across categories, counts only, never
  guest data).
- `POST /api/public/holds` — captcha + rate limits; freezes price/terms for
  `booking_settings.hold_minutes` and blocks inventory. Returns a hold token
  (only its SHA-256 is stored). `POST /api/public/holds/:id/release` frees it.
- `POST /api/public/reservations` — direct creation (captcha) or hold
  conversion (`holdId` + `holdToken`, matching stay and guest email).
  Always `pending`, no room assignment; a signed-in guest is linked from the
  server session only.
- `POST /api/public/reservations/lookup` and
  `POST /api/public/reservations/cancel` — reference + guest email,
  rate limited; cancel requires a flexible snapshot and check-in after
  today (UTC), and is idempotent once cancelled.
- `POST /api/admin/reservations` — verified staff/admin only; may confirm
  immediately and assign a physical room.

Reservation creation, hold consumption, audit, and email outbox intents
commit in one transaction. Email delivery itself is still the separate
outbox worker gate (U12); booking writes never depend on it.

## Storage, SSE, and Admin CRUD API

- Storage (admin only): `POST /api/admin/storage/objects?filename=...` with a
  raw `image/jpeg|png|webp|avif` or `video/mp4|webm` body (streamed to the
  private `STORAGE_ROOT` volume, 10 MiB images / 50 MiB video, magic bytes
  must match), `GET` list/detail, `POST .../:id/sign` (TTL capped at 300 s),
  `DELETE` (409 while referenced by gallery/category photos). Downloads are
  `GET /api/storage/objects/:id/download?exp=&sig=` only; there is no public
  bucket or permanent URL. Visible gallery items and active category photos
  that reference `storage://<id>` are served fresh signed URLs by the public
  projections.
- SSE: `GET /api/public/events` (published/visible/active invalidations plus
  subject-free `occupancy.changed`; never guest data) and
  `GET /api/admin/events` (verified staff/admin; admins also receive
  admin-audience events). Both replay with `Last-Event-ID` (or
  `?lastEventId=`), send `ready`/`resync` control events and heartbeats, and
  the staff stream closes when the session or role is revoked.
- Admin CRUD: `room-categories`, `physical-rooms`, `rate-plans`,
  `site-content`, `faqs`, `gallery-categories`, `gallery-items` (admin), `inventory-blocks`
  (staff, overlap-checked), singleton `booking-settings` / `site-settings` /
  `notification-settings` (admin GET/PATCH), `payments` (admin
  create/read/status; USD only; refunds capped at the un-refunded remainder;
  no delete), plus `dashboard`, reservation detail/patch, `users`,
  `invitations`, and `audit-events` reads. Writes are zod-strict,
  allowlist-column, audited, and emit SSE invalidations via DB triggers.

## Database roles

`siwa_migrator` owns the database/schema/objects and runs migrations;
`siwa_runtime` is the API role (DML only, cannot rewrite audit/domain-event
history or fake migrations); `siwa_backup` is SELECT-only for `pg_dump`.
PUBLIC has no connect, schema, table, sequence, or function privileges.
Bootstrap once as the cluster superuser with `db/bootstrap-roles.sh`
(passwords from the secret store); the staging compose file runs it as a
PostgreSQL init script on a fresh volume and provides one-shot `migrate`
(profile `tools`) and `backup` (profile `backup`) services.

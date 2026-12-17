# Phase 3 Backend Integration — Status

Backend scope of the Phase 2/3 branch, integrated with the frontend
cutover wiring, the `/api` proxy allowlist, and staging compose env
pass-through in the same PR. No deploy, DNS, or real secret was involved.
Better Auth remains conditional, not production approved; U15/Phase 1C.4B
owner gates still apply.

## Done and verified locally

- Standalone Fastify 5.12.10 + TypeScript package (`backend/package.json`),
  versions pinned to the U03-U12 spike-proven set: better-auth 1.7.30,
  @better-auth/drizzle-adapter 1.7.30, drizzle-orm 0.45.4, pg 8.23.1,
  zod 4.6.7 (zod 3 conflicts with better-auth 1.7.30 peer range).
- Fail-closed config: `DATABASE_URL` (PostgreSQL), `BETTER_AUTH_SECRET`
  (32+), `APP_ORIGIN`; production requires https; Google/Apple pairs are
  all-or-nothing; no secret defaults anywhere.
- Better Auth with the owner conditions: cookie cache disabled,
  `trustedProviders: []`, `disableImplicitLinking: true`,
  `requireLocalEmailVerified: true`, `allowUnlinkingAll: false`,
  verified provider email required to create/link, explicit link gated by
  a hashed single-use reauth grant checked in `validateUserInfo` and
  consumed atomically in `databaseHooks.account.create.before`.
  Google/Apple activate only when their env pair is present.
- Identity/authorization: server session only, fresh `user_roles` read per
  request, 30-day absolute session cap, default-deny guards
  (auth/verified/staff/admin), immediate session and role revocation.
- Migrations (forward-only, advisory lock, per-file transaction, SHA-256
  checksum drift detection):
  - `0001_identity.sql` — Better Auth tables, `user_roles` (admin/staff,
    last-admin trigger), profiles, bootstrap state, hashed invitations,
    reauth grants, audit events, rate-limit store.
  - `0002_domain.sql` — room categories, physical rooms, rate plans,
    inventory blocks, booking/site settings, reservations (with the
    no-double-room exclusion constraint), payments, site content, FAQs,
    gallery. Ported from the previous schema with user references changed
    to text ids; RLS policies, anon/authenticated grants, and SECURITY
    DEFINER RPCs intentionally not ported.
  - `0003_ops.sql` — contact messages, notification settings, email
    outbox, used captcha tokens, storage metadata.
  - `0004_booking.sql` — persistent inventory holds (hashed token, frozen
    price/terms, expiry), reservation request fingerprints for idempotency,
    booking check-in/out times, rate-plan invariants and the seasonal-rate
    validation trigger ported from the previous schema.
  - `0005_storage_events_roles.sql` — storage metadata completion (filename,
    content-type/size/sha256 checks, gallery `storage_object_id` FK), the
    `domain_events` SSE log with audience-filtered triggers (draft/hidden
    rows never emit publicly; occupancy events carry no subject), and DB
    role separation: siwa_migrator (owner) / siwa_runtime (DML only,
    append-only audit + domain events, read-only migration state) /
    siwa_backup (SELECT only), PUBLIC revoked on database/schema/tables/
    sequences/functions, default privileges for future migrator objects.
- API boundary: origin guard on mutations (provider callbacks exempt),
  forwarding headers stripped and replaced with socket-peer IP,
  `trustProxy: false`, security headers, 1 MiB body limit, explicit 404
  default deny, `/healthz` (liveness) and `/readyz` (DB + migration count
  - PostgreSQL major).
- Routes: public site/rooms projections (published/visible/active only),
  contact submission (captcha fail-closed, rate limited, idempotent),
  `/api/me`, profile update, own reservations, reauth grants,
  revoke-all-sessions, bootstrap claim (idempotent replay), invitation
  accept, admin invitations create/revoke, role revoke (reauth + last
  admin + suspend pending admin invitations), admin session revocation,
  staff reservation list/status transitions, staff contact inbox,
  staff reschedule (preview/apply, server-repriced) and guest-detail
  edits, offset pagination with total/hasMore on the staff queues
  (reservations, contact messages; limit capped at 100), staff-readable
  catalog rows (room categories, physical rooms, rate plans) and
  payments with writes staying admin-only, and the admin ops surface
  (`GET /api/admin/ops/status`, email outbox list/retry/flush, storage
  sweep). The web-tier proxy allowlist forwards all of these.
- Booking (ported from `create_public_reservation`,
  `guest_cancel_reservation`, `assert_available`, and the pricing engine):
  `POST /api/public/quote` (server pricing incl. seasonal rates, tax,
  service fee, deposit; sellable count), `GET /api/public/availability`
  (per-night counts only, 366-night cap), `POST /api/public/holds` +
  release (captcha, rate limits, price frozen for `hold_minutes`, hashed
  token), `POST /api/public/reservations` (direct with single-use captcha
  or hold conversion; always pending, session-linked guest only),
  lookup/cancel by reference + email (flexible snapshot, check-in after
  today UTC, idempotent once cancelled), and `POST /api/admin/reservations`
  (verified staff/admin, may confirm and assign a room, role rechecked in
  the transaction). Inventory mutations serialize per category with an
  advisory transaction lock; reservation + hold consumption + audit + email
  outbox intents commit together. Idempotency: `clientRequestId` plus a
  payload fingerprint — same payload replays the original result, a
  different payload is `409 idempotency_conflict` instead of returning the
  original reference (deliberate deviation from the old RPC). Staff
  confirm/reject/cancel transitions enqueue the same guest email intents
  as the old trigger; the transition table now matches the old schema
  exactly (`payment_failed` → awaiting_payment/cancelled/expired).
- Storage (U10): private filesystem volume (`STORAGE_ROOT`), streamed
  admin-only uploads (jpeg/png/webp/avif/mp4/webm, magic-byte verified,
  10/50 MiB caps, sha256 recorded), list/detail/sign/delete (delete blocked
  while referenced), HMAC signed download URLs capped at 300 s (dedicated
  `STORAGE_SIGNING_SECRET` or domain-separated derivation), and public
  projections minting fresh signed URLs for visible gallery / active
  category `storage://` references. No public bucket.
- SSE (U11): `GET /api/public/events` and `GET /api/admin/events` over the
  trigger-fed `domain_events` log with pg_notify wakeup, Last-Event-ID
  replay (500-event cap, `resync` on retention gap), heartbeats, and
  per-heartbeat session/role revalidation that closes revoked staff
  streams. Payloads are resource/action/subject-id only.
- Admin CRUD: room categories, physical rooms, rate plans, site content,
  FAQs, gallery items (admin); inventory blocks (staff, overlap 409);
  booking/site/notification settings singletons; payments (admin,
  refund ceiling, no delete); dashboard counts, reservation detail/patch,
  users/invitations/audit reads. Zod-strict, allowlist columns, audited.
- DB role separation wired in Docker: backend connects as siwa_runtime,
  one-shot `migrate` service (profile `tools`) as siwa_migrator, one-shot
  `backup` pg_dump (profile `backup`) as siwa_backup, private storage and
  backup volumes, fresh-volume init script (`backend/db/init/` +
  `bootstrap-roles.sql`) creating LOGIN roles from operator passwords and
  transferring ownership to the migrator. Production config refuses a
  non-runtime DATABASE_URL; the migration runner refuses runtime/backup.
- Turnstile verifier wired from env (`TURNSTILE_SITE_KEY`/
  `TURNSTILE_SECRET_KEY` pair, optional hostname/action allowlists):
  public contact/booking/hold submissions verify single-use tokens
  with replay pre-check; unset means fail-closed 503 as before.
- Email outbox dispatcher and automatic worker: booking/contact rows are
  drained immediately at backend startup and then polled (default 15s,
  batch 20) when a provider is configured; list/retry/flush remain admin
  diagnostics. Backoff, stuck-sending recovery, SKIP LOCKED claims, and
  provider idempotency prevent duplicate logical sends. Auth intents are
  never dispatched from the outbox. Default mailer is a fail-closed no-op;
  mock mailer is tests/local only and refused in production.
- Storage retention/orphan sweep: dry-run plan by default; deletion
  needs explicit confirmation, an actor, and
  `STORAGE_SWEEP_DELETE_ENABLED=true`, with bounded orphan-age and
  unreferenced-retention knobs. Audited.
- Staging compose passes the Turnstile/email/storage-sweep env names
  through to the backend service (interpolation only, empty =
  fail-closed defaults).
- Tests: `npm run typecheck` and `npm run build` pass; `npm test` passes
  49/49 on disposable PostgreSQL 18 clusters (synthetic data only),
  including platform tests for CRUD authorization/validation/conflicts,
  payment refund ceiling, storage magic bytes + signed-URL expiry/tamper/
  reference protection, SSE audience filtering/replay/no-PII/revocation,
  live DB-role checks (runtime DML-only, backup read-only, PUBLIC
  cannot connect), reschedule/guest-edit integrity, staff pagination
  beyond 50, Turnstile hostname/action/replay rejection, outbox
  flush/retry/backoff, and sweep dry-run/delete/master-switch refusal.

## Not done / explicit gaps

- Resend adapter is implemented for auth mail, outbox notifications, and
  direct staff/admin invitation email when `EMAIL_PROVIDER=resend` with
  `RESEND_API_KEY` and `EMAIL_FROM`. Invitation tokens are never stored
  raw (including in the outbox or audit); the invitation id is the
  provider idempotency key, a successful send returns no token to the
  admin, and the one-time manual link is returned only when the provider
  is not configured or a send fails. Real staging invitation delivery
  still requires deployment and a live send test.
- Turnstile needs real keys in the backend env plus the site key in
  the web build; without them public forms stay fail-closed. Real
  Cloudflare validation is untested.
- Holds freeze the quoted price for their lifetime; rotating
  `BETTER_AUTH_SECRET` invalidates outstanding hold tokens (bounded by
  `hold_minutes`). "Today" for date rules is the UTC date, matching the
  previous server; switching to Africa/Cairo is an owner decision.
- Real Google/Apple validation (callbacks, Private Relay, revocation,
  form_post) is untested: no credentials were used. This is the U15 gate.
  Provider-only sign-up for a brand-new guest is allowed when the provider
  email is verified; linking to an existing account always needs a grant.
- Storage is a single-host filesystem volume: it needs its own off-host
  backup next to the database dump and a restore rehearsal. The sweep
  endpoint exists and can run on the opt-in maintenance scheduler
  (dry-run unless the deletion master switch is on). Signed URLs are bearer
  credentials for their 5-minute life.
- `domain_events` retention/pruning and the storage sweep have an opt-in
  maintenance scheduler (`src/maintenance.ts`, migration 0008 bounded
  SECURITY DEFINER prune function; `siwa_runtime` still has no direct
  DELETE on the append-only log). It is disabled by default
  (`MAINTENANCE_ENABLED`), the scheduled sweep is dry-run unless
  `STORAGE_SWEEP_DELETE_ENABLED` is also true, and enabling either on
  staging/production is an owner decision. Status (config + last tick
  counts) is in `GET /api/admin/ops/status` under `maintenance`.
- TLS to PostgreSQL, external backup copy + restore drill, Dokploy
  bring-up of the new volumes/profiles, and load testing on KVM 1 remain
  staging gates (U15). Docker images were not built in this environment.
- `npm start` runs via tsx; the image runs the compiled `dist/`.
  Migrations are an explicit migrator step (`npm run migrate` /
  compose profile `tools`), never on boot.

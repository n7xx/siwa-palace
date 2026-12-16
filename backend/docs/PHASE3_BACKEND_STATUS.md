# Phase 3 Backend Integration — Status

Scope executed in `backend/` only. CI, Docker, and frontend files were
deliberately not touched (parallel work). No commit, push, deploy, DNS, or
real secret was involved. Better Auth remains conditional, not production
approved; U15/Phase 1C.4B owner gates still apply.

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
  staff reservation list/status transitions, staff contact inbox.
- Tests: `npm run typecheck` passes; `npm test` passes 8/8 (5 config unit
  tests + 3 integration tests on a disposable PostgreSQL 18.7 cluster over
  a Unix socket, synthetic users only). Covered: migrations idempotence,
  health/readiness, default deny, origin guard, public projection
  filtering, unverified denial, cookie attributes, no cookie-cache cookie,
  bootstrap lifecycle, invitation lifecycle, staff/admin separation,
  unverified-admin denial, captcha fail-closed, reservation ownership and
  transitions, reauth single-use, immediate revocation, last-admin
  protection, audit trail.

## Not done / explicit gaps

- Booking creation is `501 booking_creation_not_implemented`: pricing,
  availability, holds, and the old `create_public_reservation` logic are
  not ported yet. Guest cancel/reschedule are also not ported.
- Email delivery is not integrated (U12): the default mailer records an
  outbox intent row with status `skipped` and never stores the token URL,
  so verification/reset mail is not delivered until a provider mailer is
  injected. Invitation tokens are returned once to the inviting admin.
- Captcha verification is an injection point only; no Turnstile verifier
  is wired, so public contact stays fail-closed (503) by default.
- Real Google/Apple validation (callbacks, Private Relay, revocation,
  form_post) is untested: no credentials were used. This is the U15 gate.
  Provider-only sign-up for a brand-new guest is allowed when the provider
  email is verified; linking to an existing account always needs a grant.
  Unlink and provider-revocation endpoints from U04 are not ported.
- Storage binaries (U10), realtime/polling (U11), SSR identity forwarding
  (U08), and proxy topology beyond socket-peer-first (U09) are not
  integrated; only their metadata/tables and header handling exist.
- Admin CRUD for rooms/plans/content/gallery/settings, payments recording,
  and dashboard data endpoints are not implemented; staff surface is
  reservations + contact inbox only.
- Database role separation (app vs migration vs backup), TLS, backup/
  restore wiring, and load testing on KVM 1 remain staging gates (U15).
- `npm start` runs via tsx; a compiled build step can be added when the
  deployment shape is decided. Migrations run via `npm run migrate` or
  `RUN_MIGRATIONS_ON_BOOT=1`.

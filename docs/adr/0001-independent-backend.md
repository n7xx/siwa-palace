# ADR 0001: Independent backend, PostgreSQL 18, no Supabase/Lovable

Status: accepted (owner decision, 2026-12-16). Recorded retrospectively
so the reasoning survives outside chat history.

## Context

Siwa Palace started on Lovable with the owner's Supabase project (Auth,
PostgREST/RLS, Storage, Realtime). The owner decided to self-host
everything on a Hostinger VPS: no Lovable, no Supabase in any form
(cloud or self-hosted), all current Supabase data is demo/QA only and
will not migrate as production data. Google and Apple login are required
at launch; payment is last and not yet implemented.

## Decision

- TanStack Start frontend talks only to a custom Fastify + TypeScript
  backend over a same-origin `/api` proxy. The browser never holds
  database credentials and never learns the backend address.
- PostgreSQL 18 native on the VPS, private network only, role split:
  `siwa_migrator` (owner, migrations), `siwa_runtime` (DML only),
  `siwa_backup` (SELECT only), PUBLIC revoked. Authorization is
  default-deny in the API layer; there is no RLS and no RPC surface.
- Better Auth (conditional candidate, not yet production-approved) with
  opaque cookie sessions, cookie cache disabled, no implicit account
  linking, explicit link only via reauth grant. Conditions for final
  approval: real Google/Apple verification, real restore rehearsal,
  staging parity.
- Forward-only checksummed SQL migrations; forward-fix rollback.
- Private filesystem storage behind HMAC signed URLs (max 5 min); no
  public bucket, no permanent links.
- SSE over an append-only `domain_events` log with Last-Event-ID replay
  and polling/resync fallback; WebSocket rejected for now.
- Transactional email outbox; delivery never blocks booking writes.
  Resend adapter wired behind explicit config; fail-closed otherwise.
- Socket-peer-first client IP: forwarding headers are never trusted
  until an explicit trusted-proxy design is reviewed.

## Consequences

- The team owns auth, authorization, backup/restore, and monitoring;
  the ops runbook and staging gates exist because of this.
- Frontend cutover completed surface-by-surface behind
  `VITE_BACKEND_API_ENABLED`; flag-off mode fails closed and legacy code
  is deleted (see docs/supabase-legacy-removal.md).
- KVM 1 sizing (1 vCPU / 4 GB) is unproven until staging load tests run
  against the full stack.

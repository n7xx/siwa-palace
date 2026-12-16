# Phase 2 and Phase 3 status

Date: 2026-12-16

## Completed in this branch

- Phase 2 CI: GitHub Actions for quality, tests, node-server build, dependency audit, and secret scanning. Actions are pinned by commit SHA and permissions are read-only.
- Phase 3 modified staging backend: independent Fastify and TypeScript service, conditional Better Auth with cookie cache disabled and implicit linking disabled, PostgreSQL 18 migrations, default-deny authorization, health and readiness routes, and domain tables with booking integrity constraints.
- Frontend same-origin API boundary and server-side `/api` proxy. The backend and database publish no host ports in the staging compose topology.
- Docker and Dokploy staging configuration for web, backend, and PostgreSQL 18.

## Verification

- Frontend typecheck passed.
- Frontend tests passed: 210 tests in 33 files.
- Node-server build passed.
- Backend typecheck, build, and tests passed: 8 tests including PostgreSQL integration.
- Local web and backend integration checks passed for SSR, proxy rejection, origin rejection, and backend validation.

## Known baseline and remaining work

- Repository lint and format checks are red from pre-existing formatting debt across 209 files. This branch does not hide that result with continue-on-error.
- Dependency audit and Gitleaks require their first GitHub run for full verification.
- Docker images were not built locally because Docker is unavailable in the execution environment. Dokploy staging bring-up remains required.
- Booking creation still returns an explicit 501 until pricing, availability, holds, and guest cancellation are ported and reviewed.
- Email delivery, Turnstile, real Google and Apple validation, provider unlink and revocation, file storage, realtime, full admin CRUD, database role separation, external backup, restore drill, and KVM 1 load testing remain open.
- Existing Supabase callers have not been switched yet. No production deployment, apex DNS change, purchase, external credential, or deletion is included.

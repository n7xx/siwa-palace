# Phase 2 and Phase 3 status

Date: 2026-12-16

## Completed in this branch

- Phase 2 CI: GitHub Actions workflow prepared for quality, tests, node-server build, dependency audit, and secret scanning, with actions pinned by commit SHA and read-only permissions. The workflow file itself is not in the repository yet: adding it needs a credential with workflow permission, which the automation credential for this branch does not have. CI is therefore not active until the owner adds `.github/workflows/ci.yml` and verifies the first runs. See `docs/ci.md`.
- Phase 3 modified staging backend: independent Fastify and TypeScript service, conditional Better Auth with cookie cache disabled and implicit linking disabled, PostgreSQL 18 migrations, default-deny authorization, health and readiness routes, and domain tables with booking integrity constraints.
- Frontend same-origin API boundary and server-side `/api` proxy. The backend and database publish no host ports in the staging compose topology.
- Frontend cutover wiring behind the build-time flag `VITE_BACKEND_API_ENABLED` (only the exact value `true` enables it; default off keeps the legacy Supabase path, so identity always comes from exactly one system per deployment). In cutover mode the frontend uses the independent API for: SSR identity seeding plus auth context, email/password and social sign-in, sign-up, password reset, verification resend, invitation acceptance (`/auth/invite`), guest profile and booking history, public site/rooms/availability, booking creation, guest lookup and cancellation, staff manual booking, contact submission, admin/staff booking and site data with diff persistence over the CRUD contracts (categories, rooms, rate plans, blocks, payments, content, FAQs, gallery, site/booking/notification settings), reservation status/notes/assignee/room patches, contact messages, dashboard counts, users/invitations lists with invitation revoke and reauth-gated role revoke, media upload to backend storage (`storage://` references), and SSE realtime with polling fallback. The proxy allowlist covers every registered backend route, streams SSE without a proxy timeout, and streams admin media uploads (media types only, 50 MiB cap) and signed downloads.
- Docker and Dokploy staging configuration for web, backend, and PostgreSQL 18.

## Verification

- Frontend typecheck passed.
- Frontend tests passed: 231 tests in 34 files (2026-12-16, after cutover wiring).
- Node-server build passed, both with the cutover flag off and with `VITE_BACKEND_API_ENABLED=true`.
- Backend typecheck, build, and tests passed: 8 tests including PostgreSQL integration.
- Local web and backend integration checks passed for SSR, proxy rejection, origin rejection, and backend validation.

## Known baseline and remaining work

- Lint and format baseline fixed locally on 2026-12-16: format failures went from 209 files to 0 on the baseline set (36 generated locale catalogs are now excluded in `.prettierignore`), and lint errors from 5,929 to 0 on the baseline files, with the same 27 pre-existing warnings left untouched because fixing them would change behavior. Details and before/after counts are in `docs/ci.md`. Whole-tree checks still need a clean re-run once parallel in-progress work in this worktree settles, and again on GitHub once the workflow file lands.
- Dependency audit and Gitleaks require their first GitHub run for full verification.
- Docker images were not built locally because Docker is unavailable in the execution environment. Dokploy staging bring-up remains required.
- Cutover-mode gaps that remain, precisely: backend captcha verifier is not wired in the backend server yet, so public contact/booking submissions fail closed (`captcha_not_configured`) until it is; email delivery (verification, reset, invitation, notification outbox list/retry/flush) has no backend mailer or outbox endpoint yet, so the emails page shows settings only; staff (non-admin) cannot list physical rooms, categories, rate plans or payments (admin-only endpoints), so staff room assignment and finance views are incomplete; admin reservation and contact-message lists are capped at 50 rows by contract; guest booking history (`/api/me/reservations`) has no payments, category snapshot or verified-email matching, so balances stay hidden there; reservation guest-detail edits and rescheduling have no endpoint and are refused; account linking/unlink, provider revocation UI, bootstrap claim UI and session-revoke UI are not built (typed clients exist); admin gallery previews of `storage://` items do not resolve to signed URLs in the dashboard yet; visitor availability beyond the 92-night window can overstate when a long booking covers the whole window (server re-checks creation); password hint copy still says 8 characters while the backend minimum is 12; real Google and Apple validation remains blocked on credentials and the owner gate.
- Database role separation, external backup, restore drill, and KVM 1 load testing remain open.
- Legacy Supabase code remains for flag-off deployments and must only be removed after flag-on staging verification covers every surface. No production deployment, apex DNS change, purchase, external credential, or deletion is included.

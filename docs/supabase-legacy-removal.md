# Supabase legacy removal: complete in code

Decision: legacy code removal is complete. The original evidence below
was reviewed 2026-12-16 against main `43430fb`; every surface has since
moved to the independent API and the final cleanup removed the remaining
dependency, environment, compose, Dockerfile, CSP, scripts, and folder
references. Hosted-service decommissioning remains a separate owner gate
after production stability and explicit deletion approval.

## Evidence

- 29 files under `src/` reference Supabase; 5 import
  `@supabase/supabase-js` directly (`src/integrations/supabase/*`,
  `src/lib/backend/booking-repo.ts`, `pricing.server.ts`).
- Live surfaces still on Supabase: auth (`AuthForm.tsx`,
  `auth-context.tsx`), booking data (`src/lib/booking/db.ts`,
  `booking-repo.ts`, 638 lines), dashboard providers and roles
  (`roles.ts`), realtime (`realtime.ts`, 302 lines), media storage
  (`media.ts`), captcha token store and email outbox server functions,
  staff/reservation server functions.
- The independent path exists in parallel: `src/lib/api/` client and
  contracts, same-origin proxy allowlist, `VITE_BACKEND_API_ENABLED`
  cutover flag. Per `docs/staging-dokploy.md`, nothing calls this layer
  for live flows yet; the web container still injects Supabase variables
  at runtime and serves the Supabase-backed app.
- `supabase/` migrations and `@supabase/supabase-js` in root
  `package.json` are therefore load-bearing, not dead code.

## Safe removal sequence (per surface, each its own reviewed change)

1. Verify the backend surface on staging (auth, booking, dashboard,
   storage, realtime, email) with real providers where required.
2. Switch the surface behind `VITE_BACKEND_API_ENABLED`, keep the
   Supabase path until staging proves the new one.
3. Delete that surface's Supabase code and its tests in the same change
   that removes the last caller; grep must show zero references.
4. Last: remove `src/integrations/supabase/`, `supabase/`, the
   dependency, and Supabase env vars from compose/Dockerfile/examples.
5. Owner gate: decommission the hosted Supabase project only after
   production cutover and a verified backup of anything worth keeping
   (current data is demo/QA by owner statement, reconfirm at cutover).

## Progress

- Contact messages (admin list/status/delete and the dashboard
  new-message count) are independent-API only; their Supabase branches
  were removed and `legacy-boundary.test.ts` guards against regrowth.

- Admin emails (notification settings, outbox list, flush and retry)
  are independent-API only; their Supabase branches were removed and
  `legacy-boundary.test.ts` guards against regrowth.

- Admin users are independent-API only; their Supabase branches were
  removed and `legacy-boundary.test.ts` guards against regrowth.

- Admin reservations (team list and reschedule) are independent-API
  only; their Supabase and legacy server-function branches were removed
  and `legacy-boundary.test.ts` guards against regrowth.

- Password reset (`routes/reset-password.tsx`) is independent-API
  only: the backend token flow is the sole path, the legacy hash
  recovery branch was removed, and `legacy-boundary.test.ts` guards
  against regrowth.

- Site store and booking providers (`lib/store-context.tsx` and
  `lib/booking/db.ts`) are independent-API only; their Supabase read and
  write branches were removed, flag-off mode fails closed, and
  `legacy-boundary.test.ts` guards against regrowth.

- Auth surface (`components/AuthForm.tsx`, `lib/auth-context.tsx`,
  authenticated route gate, `lib/backend/roles.ts`) is independent-API
  only; its Supabase branches were removed and `legacy-boundary.test.ts`
  guards against regrowth. Apple stays hidden and skipped by owner
  decision.

- Site media upload (`lib/backend/media.ts`) is independent-API only;
  the legacy storage bucket branch and its ten-year signed links were
  removed, flag-off mode fails closed, and `legacy-boundary.test.ts`
  guards against regrowth.

- Realtime (`lib/backend/realtime.ts`) is independent-API only through
  backend SSE, with bounded polling fallback. The legacy Supabase
  realtime subscription, browser client, and dynamic loader were
  deleted; flag-off mode reports offline and polls visible tabs instead
  of loading Supabase. `legacy-boundary.test.ts` guards against regrowth.

- Server functions and legacy backend modules are deleted: reservation,
  staff, availability, and contact server functions; guest profile legacy
  branches; `booking-repo`, `pricing.server`, `email.server`, and
  `captcha.server`; and the whole `src/integrations/supabase/` folder.
  Callers (checkout, manage, confirmation, manual booking, guest history,
  contact form, integrations status) are independent-API only and fail
  closed when the cutover flag is off. `legacy-boundary.test.ts` guards
  against regrowth.
- Final cleanup deleted the `@supabase/supabase-js` dependency and its
  lockfile entries, the two Supabase-only scripts, the `supabase/`
  migrations folder, Supabase env vars from examples/compose/Dockerfile,
  and the broad legacy CSP connect-src. CSP now always pins connect-src
  to self plus Turnstile. README, AGENTS, backend reference, ADR status,
  and stale comments were updated. Persisted legacy media URL
  normalization remains only to map retired hosted photo URLs to local
  placeholders; it makes no network call.

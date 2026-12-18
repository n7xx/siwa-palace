# Production gates status

Last reconciled: 2026-12-18 14:29 (Africa/Cairo), main through PR 191
(`bd68e41`). Production was manually deployed at PR 191 after the
migration-order fix; migrate exited 0 before backend started, web,
backend, and database were healthy, `/api/public/rooms` returned JSON,
and the admin workspace loaded without the hotel-data error.
This file is the single status list for the remaining production gates.
Older still-open lists in other operations documents may lag behind it.
Apple sign-in is deliberately skipped by owner decision. Programmatic
Tab payment integration is a documented NO-GO (no independent API,
Sandbox, or Webhooks); the manual Tab Semi Auto staff flow merged in
PR 154 to PR 159 and deployed with main, but payment activation is not
started and needs the owner. Launch content is deferred by the owner
and will be entered later from the website dashboard; licensed temporary
images are approved and labeled illustrative until owner photography
arrives. Owner decision on 2026-12-18: website prices and payments are
USD only, with other currencies available only in the staff dashboard
converter. Migration 0017 re-denominated legacy EGP operational rows and
removed display-rate settings; it is production-deployed with PR 191.
Owner room prices still need review in USD from the dashboard.

## Verified done

- Staging is live on the independent stack (Fastify API, Better Auth,
  native PostgreSQL 18, private storage, SSE) with Supabase environment
  values empty, and the legacy Supabase code path has been removed from
  the application surfaces in slices through PR 78. Staging homepage,
  rooms, book, and the public rooms API returned 200 again on
  2026-12-17 after the PR 122 deploy, with web, backend, and database
  containers healthy.
- Google sign-in and account linking are verified live on staging.
  Cloudflare Turnstile is live and fail-closed. Resend sends from the
  verified domain, and a test booking email was delivered.
- Better Auth endpoint allowlist merged in PR 118 and verified live:
  only the exact method and path pairs the product uses reach the auth
  handler at both the web-tier proxy and the backend. Sensitive
  endpoints the UI never offers (for example update-user and
  revoke-sessions) return 404 live, so they cannot bypass the custom
  reauth-gated, audited account routes. The Apple callback is not
  allowlisted; Apple stays skipped.
- CI is live on GitHub Actions and green on main. The verify and
  backend jobs are the gates; Vercel preview failures during this
  period were deployment rate limits, not code failures. Backend CI
  landed in PR 125: backend typecheck, build, and tests run against
  PostgreSQL 18 in CI, and main CI is green with both jobs, so a
  backend type or test regression can no longer merge green.
- Daily encrypted off-VPS backup to Cloudflare R2 is deployed
  (PR 80), with a verified first snapshot. Retention policy approved by
  the owner: 30 daily and 12 weekly, RPO 24 hours, RTO target 4 hours.
  PR 94 fixed retention so it actually prunes: `restic forget --prune`
  grouped by tags, because the default host and path grouping put every
  timestamped dump in its own group and retained everything.
  The backup service is a long-running daily loop (03:15 Africa/Cairo,
  hourly retry on failure, immediate run when the success heartbeat is
  missing or older than 26 hours), and each snapshot also carries the
  source database fingerprint so a restore drill can compare counts
  and checksums mechanically. The heartbeat is written only after
  dump, fingerprint, upload, prune, and check all succeed.
  The loop itself was repaired and proven live through PR 108, PR 119,
  PR 121, and PR 122: a stray one-off deploy command that removed the
  backup container, storage read permissions, heartbeat write
  permissions on the monitor-state volume, and BusyBox date rejecting
  GNU relative-day syntax in the next-run calculation. Final live
  evidence on 2026-12-17: `BACKUP_OK fingerprint=included` with
  snapshot `9974ef35`, heartbeat written, backup service steady
  running after the PR 122 deploy with no invalid-date errors, next
  scheduled run 03:15 Africa/Cairo. The restore drill below is done.
  The backup absence alert is also proven live (2026-12-18): with the
  heartbeat temporarily aged, the monitor sent the down alert
  (`sent=true`, status 200) at 23:53, and after the original heartbeat
  `2026-12-17T19:39:41Z` was restored it sent the recovery alert at
  00:08, with staging at 200 throughout. The first fully scheduled
  03:15 Africa/Cairo run is now proven live (2026-12-18, read from
  Dokploy backup logs): production dumped
  `siwa-20261218T011500Z.dump`, restic snapshot `5ea0edd1`,
  `BACKUP_OK tag=siwa-palace-production fingerprint=included` at
  01:15:14Z, next backup in 86386s; staging snapshot `8484227a`,
  `BACKUP_OK tag=siwa-palace-staging fingerprint=included` at
  01:15:13Z, next backup in 86387s. Both were the scheduled run, not
  an immediate or retry run: the previous next-run lines land exactly
  on 01:15:00Z. No explicit heartbeat-written line appears in the
  backup log view; the heartbeat write itself is not separately
  evidenced by log text.
- Live restore drill passed on 2026-12-17 23:41 (Africa/Cairo):
  snapshot `9974ef35` was restored with pg_restore into the disposable
  `siwa_restore_drill` database only, yielding 30 public tables with
  `schema_migrations=11`, an exact fingerprint match against the
  fingerprint stored in the snapshot, and a measured RTO of 3 seconds
  against the 4 hour target. The drill database and temp files were
  cleaned up and staging stayed at 200. One caveat is on record:
  `restic restore` exited 1 on lchown ownership metadata (operation
  not permitted under cap_drop ALL in the backup container) although
  the files restored fine, so the drill tolerated that exit only
  after verifying the dump and fingerprint files existed. The drill
  is codified as `scripts/ops/restore-rto-drill.sh` with that exact
  tolerance rule and fail-closed drill-database naming.
- Off-VPS uptime probing runs every 15 minutes from GitHub Actions
  (PR 82), opening one deduplicated alert issue on failure and closing
  it on recovery. PR 176 changed the script defaults used by the
  scheduled workflow to probe the production and staging homepages and
  rooms APIs; the first scheduled run on those four URLs still needs
  live confirmation. The on-VPS monitor still probes every 5 minutes
  and emails the owner on down and recovery transitions.
- Database review landed in PR 83: migration 0010 indexes, runtime pool
  cap, lock timeout, and a fingerprint comparison gate for ETL and
  restore verification (counts and hashes only, never row data).
  PR 90 hardened that gate: fingerprint comparison now shape-validates
  both files first, so duplicate table lines, malformed checksums, and
  negative or non-canonical row counts fail even when identical on both
  sides.
- Invitation email outbox is live: PR 89 merged token-free audit rows
  for sent, failed, and not-configured staff invitation delivery, with
  sanitized provider error codes and non-dispatchable audit-row guards,
  and live invitation delivery was verified on staging afterwards.
- Branded transactional emails merged in PR 110: one shared design
  (table layout, inline CSS, bilingual Arabic RTL block, plain-text
  twin, no external image or font dependency) across reservation,
  account, invitation, and monitor alert mail, plus an admin-only,
  rate-limited, audited email design preview in the dashboard. A
  preview was sent from the admin dashboard to the owner on 2026-12-17
  and the email log row shows Accepted by the provider with one
  attempt. Arrival in the owner inbox was not independently confirmed,
  because the connected mailbox is a different account.
- Signed Resend webhook route for bounce and complaint audit merged in
  PR 87. The staging password gate exempts exactly
  `POST /api/webhooks/resend` (PR 111 and PR 113) so Resend can reach
  private staging, and the backend boot log reports
  `resendWebhookConfigured` as a boolean, never the secret (PR 112).
  The signing secret is set and the webhook bounce gate is done live:
  a real bounce is recorded through the signed route, so this gate no
  longer blocks cutover.
- Staging password gate code is merged (PR 102 and PR 111): anonymous
  requests are challenged once a password hash is configured, the
  Resend webhook POST above is the only exemption, and the health,
  load, and Lighthouse probes send Basic auth only to the staging host
  when the password is configured. Activation is done live
  (2026-12-18): anonymous requests get 401, authenticated requests get
  200, and the on-VPS monitor and GitHub uptime probes stay green. A
  temporary Dokploy-only patch disabling the web healthcheck was needed
  because the anonymous probe got the Basic Auth 401; PR 139 fixed the
  image HEALTHCHECK to accept that 401 as liveness only under the exact
  private-staging gate condition, and removing the temporary Dokploy
  patch lines were removed on 2026-12-18 and staging redeployed with
  the real healthcheck healthy and anonymous access still blocked. The
  Dokploy file patch itself still exists without the disable lines;
  comparing it with the repo compose file and removing the whole patch
  is a separate deletion-gated step listed below.
- SEO and AEO surfaces, breadcrumb structured data, per-locale copy
  splitting, restricted CSP in independent API mode, HTML compression,
  private-path noindex on the production host (PR 86), and the
  destination guide with licensed images for all twelve places are live
  on staging. PR 93 added matching Twitter title and description in SSR,
  explicit group roles in the footer, and distinct destination and
  gallery link names. PR 91 added a localized dashboard skip link to
  the admin main landmark and lazy async admin gallery previews.
- Final UX and UI closure for booking-completion surfaces is done.
  Checkout field-level errors landed in PR 124, auth form field
  errors in PR 127, and admin manual booking field errors in PR 128:
  every noValidate form (checkout, contact, auth, booking search,
  admin manual booking) now ties validation errors to their inputs
  with aria-invalid and aria-describedby and moves focus to the first
  invalid field, and async results on booking search, manage,
  reset-password, invite, and auth sent states are announced with
  role alert or status. Loading, error, and empty states were audited
  distinct on the guest booking history. PR 127 deploy was verified
  live in Dokploy on 2026-12-18: latest deployment Done at commit
  `e252030`, web, backend, and database healthy, backup and monitor
  running, staging home and auth rendering with Google plus email and
  password and no Apple button. Remaining polish is non-blocking and
  tracked on the task board, not a cutover gate.
- Licensed temporary room and gallery images merged in PR 104 and
  verified live on staging: ten Pexels License room photographs as
  local WebP with credits, source links, and alt text stating they are
  not Siwa Palace, with temporary-photo labels on gallery, rooms, room
  detail, and booking surfaces. Owner photography replaces them from
  the dashboard when supplied.
- Initial-load trim merged in PR 93: root-needed contracts split from
  the lazy shared chunk, admin and guest mappers moved lazy, hero image
  kept high priority while logos and below-fold images are low priority,
  and SSR image preloads carry only the hero. Home modulepreload on a
  local production build fell from 599,024 to 579,149 raw bytes and
  from 194,349 to 189,177 gzip bytes.
- Trusted load proof is done: the manual GitHub Actions load workflow
  (PR 92, dispatch only, staging target fixed, bounded concurrency and
  request choices) was dispatched stepped at concurrency 1, 10, and 25
  from a trusted runner, after an earlier measurement from the Muse VM
  was discarded as measuring VM egress, not staging. The stepped runs
  passed with zero errors, concurrency 25 at p95 605 ms, and the KVM 1
  verdict is stay: no upgrade is justified on this evidence. Caveats
  stay on record: the proof was single-stack, two stacks share the
  1 vCPU and 4 GB host, and host CPU and RAM must be watched during
  the launch window and first hour. Any upgrade still needs separate
  owner purchase approval.
- Lighthouse mobile on staging is measured on all five public pages
  (home, rooms, book, destination, gallery): performance median 100,
  accessibility 100, and best-practices median 100 on every page,
  after PR 98 made the anonymous session probe return 200 instead of
  a console 401, PR 99 moved currency conversion behind a same-origin
  backend proxy, and PR 100 fixed book page LCP and CLS. SEO is 69 on
  staging only because staging is intentionally noindex. Production
  PageSpeed was later measured at 100 in all four categories, as
  recorded in the production cutover item below.
- Production cutover is done. Production is a separate Dokploy compose
  stack (`siwa-palace-production`, manual deploy, autodeploy off) with
  its own database, storage, monitor, and backup services and fresh
  production secrets generated inside Dokploy. Migrations 0001 to 0011
  applied (30 public tables), web, backend, and database containers
  healthy, and the first production backup to R2 succeeded with
  `BACKUP_OK production` and a clean restic check. Apex and www A
  records were created fresh in Namecheap pointing at the VPS with a
  five minute TTL, PremiumDNS and nameservers untouched, and both
  https://siwapalace.com and https://www.siwapalace.com serve over
  Let's Encrypt TLS; the homepage was verified live again on
  2026-12-18 at 04:48 Africa/Cairo. Production application data was
  verified empty at cutover (zero users, zero roles, zero application rows apart
  from one site_settings row), so nothing was deleted. Deletion of the
  old Supabase, Lovable, and Vercel services stays excluded until
  production is stable for 30 days of monitoring, with the conditional
  removal approval already recorded. UX, dashboard, and accessibility
  slices through PR 160 are merged with CI green and deployed to
  staging and production (main `95382c4`, both stacks healthy),
  including the admin delete-user feature (PR 144; deployed, and no
  user was deleted), decimal input steps (PR 145), admin contact
  input semantics (PR 147), checkout field limits matching the
  server caps (PR 148), manual booking guest inputs (PR 149), the
  manual Tab Semi Auto staff flow (PR 154 to PR 159, not activated),
  public privacy and terms pages (PR 157, live on production with
  sitemap and footer links), and the realtime fix keeping anonymous
  visitors off the staff stream (PR 160). The production Google
  redirect is fixed and the owner admin account exists; production
  has two admins and no visible customers. The Google OAuth app was
  published from Testing to In production (External) on 2026-12-18
  with branding homepage, privacy, and terms on siwapalace.com; a
  console notice says branding needs verification before it can be
  shown to users, and that verification is not started. Production
  PageSpeed on 2026-12-18 measured mobile and desktop Performance,
  Accessibility, Best Practices, and SEO all at 100 with no console
  errors. Turnstile and Resend are working on production. Vercel is
  disconnected from the repository; the Vercel project itself is not
  deleted.
- Dashboard and documentation slices through PR 172 are merged and
  production-deployed at `bb2346e`, including the backend translation
  proxy (PR 164), dashboard RTL and numeric-field fixes (PR 165, PR 169,
  and PR 171), and current CI, testing, staging, security, operations,
  and monitoring documentation (PR 166, PR 168, PR 170, and PR 172).
  PR 173 (guided Tab Semi Auto steps with customer-supplied data locked
  read-only for staff), PR 174 (exact localized save errors and zero
  display rates), and PR 175 (dialog headers and close controls kept
  visible while content scrolls) are merged after that production
  deploy. Their production deployment and live verification remain open;
  PR 175 also needs its post-deploy staging dialog retest recorded
  before it is treated as verified live. This does not activate payment.

## Still open gates

1. Google branding verification: the OAuth app is In production and
   homepage, privacy, and terms are live, but branding verification is
   not started in Google Cloud Console. This needs the signed-in owner
   browser session.
2. Turnstile and Resend production separation: both work on production,
   but production reused provider secrets from staging. Add the
   production hostname or a separate Turnstile widget, create a
   production Resend webhook with its own secret, and prove accept,
   reject, and bounce paths live. This needs Cloudflare, Resend, and
   Dokploy browser access; never paste secret values into chat or docs.
3. Edge 502 page: `public/502.html` exists, but Traefik/Dokploy still
   needs edge configuration for 502/503/504 when the whole web
   container is down. Verify without stopping production.
4. Repository privacy readiness: `n7xx/siwa-palace` is still public.
   Before switching it private, prove Dokploy staging autodeploy and
   production manual deploy can fetch the private repository, and prove
   GitHub Actions and branch protection still pass.
5. Dokploy staging compose patch: compare it with the repo compose
   file before any whole-patch removal, which stays deletion-gated.
6. Owner inputs: real launch content, room prices in USD, deposit
   percentages, photography, final email design approval, human review
   of machine translations, and source and rights for the local Shali
   image, which stays labeled illustrative.
7. Stability monitoring: keep watching host CPU and RAM while both
   stacks share the KVM 1 host, and delete the old Supabase, Lovable,
   and Vercel services only after production is stable and monitored
   for 30 days, under the conditional approval already recorded.

## Explicitly not blocking

- Apple sign-in: stopped by owner decision, not a launch gate.
- Payment activation: manual Tab Semi Auto code is deployed but not
  activated; programmatic Tab integration is a documented NO-GO and
  the official inquiry draft to Tab is unsent, awaiting the owner.
- Real launch content and owner photography: deferred by the owner,
  entered through the dashboard after launch.
- Deleting Supabase, Lovable, and Vercel: only after production is
  stable and monitored for 30 days.

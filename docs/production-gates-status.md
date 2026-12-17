# Production gates status

Last reconciled: 2026-12-17 (Africa/Cairo), main through PR 94 and the
PR 92 load workflow merge (`12d7b0c`). No pull requests were open at
reconciliation time.
This file is the single status list for the remaining production gates.
Older still-open lists in other operations documents may lag behind it.
Apple sign-in is deliberately skipped by owner decision. Payment is the
last phase and is not started. Launch content is deferred by the owner
and will be entered later from the website dashboard; licensed temporary
images are approved and labeled illustrative until owner photography
arrives.

## Verified done

- Staging is live on the independent stack (Fastify API, Better Auth,
  native PostgreSQL 18, private storage, SSE) with Supabase environment
  values empty, and the legacy Supabase code path has been removed from
  the application surfaces in slices through PR 78. The staging homepage
  was fetched live again on 2026-12-17 after the PR 93 and PR 94 merges.
- Google sign-in and account linking are verified live on staging.
  Cloudflare Turnstile is live and fail-closed. Resend sends from the
  verified domain, and a test booking email was delivered.
- CI is live on GitHub Actions and green on main. The verify job is the
  gate; Vercel preview failures during this period were deployment rate
  limits, not code failures.
- Daily encrypted off-VPS backup to Cloudflare R2 is deployed
  (PR 80), with a verified first snapshot. Retention policy approved by
  the owner: 30 daily and 12 weekly, RPO 24 hours, RTO target 4 hours.
  PR 94 fixed retention so it actually prunes: `restic forget --prune`
  grouped by tags, because the default host and path grouping put every
  timestamped dump in its own group and retained everything. The fix is
  merged and CI green; live scheduled prune output is still owed below.
  The backup service is a long-running daily loop (03:15 Africa/Cairo,
  hourly retry on failure, immediate run when the success heartbeat is
  missing or older than 26 hours), and each snapshot now also carries
  the source database fingerprint so a restore drill can compare
  counts and checksums mechanically. The heartbeat is written only
  after dump, fingerprint, upload, prune and check all succeed.
- Off-VPS uptime probing runs every 15 minutes from GitHub Actions
  (PR 82), verified live against the staging homepage and rooms API,
  opening one deduplicated alert issue on failure and closing it on
  recovery. The on-VPS monitor still probes every 5 minutes and emails
  the owner on down and recovery transitions.
- Database review landed in PR 83: migration 0010 indexes, runtime pool
  cap, lock timeout, and a fingerprint comparison gate for ETL and
  restore verification (counts and hashes only, never row data).
  PR 90 hardened that gate: fingerprint comparison now shape-validates
  both files first, so duplicate table lines, malformed checksums, and
  negative or non-canonical row counts fail even when identical on both
  sides.
- Signed Resend webhook route for bounce and complaint audit merged in
  PR 87. It fails closed until the owner creates the Resend endpoint
  and sets its signing secret in Dokploy; no bounce is recorded live
  before that step.
- SEO and AEO surfaces, breadcrumb structured data, per-locale copy
  splitting, restricted CSP in independent API mode, HTML compression,
  private-path noindex on the production host (PR 86), and the
  destination guide with licensed images for all twelve places are live
  on staging. PR 93 added matching Twitter title and description in SSR,
  explicit group roles in the footer, and distinct destination and
  gallery link names. PR 91 added a localized dashboard skip link to
  the admin main landmark and lazy async admin gallery previews.
- Initial-load trim merged in PR 93: root-needed contracts split from
  the lazy shared chunk, admin and guest mappers moved lazy, hero image
  kept high priority while logos and below-fold images are low priority,
  and SSR image preloads carry only the hero. Home modulepreload on a
  local production build fell from 599,024 to 579,149 raw bytes and
  from 194,349 to 189,177 gzip bytes. This is a bundle measurement, not
  a Lighthouse score.
- The manual GitHub Actions load workflow merged in PR 92: dispatch
  only, staging target fixed, bounded concurrency and request choices,
  summary and artifact output. The stepped trusted runs themselves are
  still owed below.
- Production cutover and rollback runbook is prepared (PR 83). The
  owner approved a conditional production go: execute cutover once the
  scheduled backup, external monitoring, load proof, and email gates
  below pass, without another go decision. Deletion of the old
  Supabase, Lovable, and Vercel services stays excluded until
  production is stable for 30 days of monitoring, with the conditional
  removal approval already recorded.

## Still open gates

1. Invitation email outbox: the missing invitation outbox row fix
   merged in PR 89 with token-free audit rows for sent, failed, and
   not-configured delivery. It still must deploy and be verified live
   (invitation, verification, reset, and booking mail all visible in
   the admin outbox and delivered) before cutover.
2. Backup completion: the PR 94 prune fix must be seen running on
   schedule with real prune output, absence alert when the newest
   verified backup is older than the RPO, and a live restore drill
   against staging data with fingerprint comparison and measured
   restore time recorded against the RTO target.
3. Trusted load proof: bounded read load showed zero errors at
   concurrency 10 and 25, but latency at 25 could not separate client
   network floor from server time, and host CPU and RAM were not
   observed. The PR 92 workflow is merged; dispatch it stepped at
   concurrency 1, 10, and 25 while watching host metrics. Stay on
   KVM 1 only if concurrency 10 has zero 5xx with p95 at most 1200 ms
   and concurrency 25 has zero 5xx with p95 at most 2000 ms and
   throughput at least 90 percent of the concurrency 10 run. If
   concurrency 25 fails twice, fix off-host builds, resource limits,
   and public caching first, then retest before any upgrade decision.
4. Lighthouse mobile performance above 99 is not yet proven with a
   trusted measurement, and the final UX and UI pass is not closed.
   Local Chrome startup is blocked in the current execution
   environment, so the score needs a staging or quiet-hardware run.
   Non-blocking polish may be explicitly deferred by the owner, but
   the score itself must be measured, not assumed.
5. Live bounce proof after the owner sets the Resend webhook secret,
   plus admin email outbox proof with a real admin session on staging.
6. Cutover execution itself, only after gates 1 to 4 pass: production
   domains and TLS in Dokploy, apex and www records created fresh with
   a short TTL, Google OAuth production origin and redirect, Turnstile
   production hostname, monitoring repointed to production URLs,
   backup immediately before cutover, smoke checks, and first-hour
   watch. Rollback triggers and steps are in the cutover runbook.

## Explicitly not blocking

- Apple sign-in: stopped by owner decision, not a launch gate.
- Payment: last phase, starts only after everything else is done.
- Real launch content and owner photography: deferred by the owner,
  entered through the dashboard after launch.
- Deleting Supabase, Lovable, and Vercel: only after production is
  stable and monitored for 30 days.

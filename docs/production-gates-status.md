# Production gates status

Last reconciled: 2026-12-17 (Africa/Cairo), main through PR 89.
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
  the application surfaces in slices through PR 78.
- Google sign-in and account linking are verified live on staging.
  Cloudflare Turnstile is live and fail-closed. Resend sends from the
  verified domain, and a test booking email was delivered.
- CI is live on GitHub Actions and green on main. The verify job is the
  gate; Vercel preview failures during this period were deployment rate
  limits, not code failures.
- Daily encrypted off-VPS backup to Cloudflare R2 is deployed
  (PR 80), with a verified first snapshot. Retention policy approved by
  the owner: 30 daily and 12 weekly, RPO 24 hours, RTO target 4 hours.
- Off-VPS uptime probing runs every 15 minutes from GitHub Actions
  (PR 82), verified live against the staging homepage and rooms API,
  opening one deduplicated alert issue on failure and closing it on
  recovery. The on-VPS monitor still probes every 5 minutes and emails
  the owner on down and recovery transitions.
- Database review landed in PR 83: migration 0010 indexes, runtime pool
  cap, lock timeout, and a fingerprint comparison gate for ETL and
  restore verification (counts and hashes only, never row data).
- Signed Resend webhook route for bounce and complaint audit merged in
  PR 87. It fails closed until the owner creates the Resend endpoint
  and sets its signing secret in Dokploy; no bounce is recorded live
  before that step.
- SEO and AEO surfaces, breadcrumb structured data, per-locale copy
  splitting, restricted CSP in independent API mode, HTML compression,
  private-path noindex on the production host (PR 86), and the
  destination guide with licensed images for all twelve places are live
  on staging.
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
2. Backup completion: retention prune actually running on schedule,
   absence alert when the newest verified backup is older than the
   RPO, and a live restore drill against staging data with fingerprint
   comparison and measured restore time recorded against the RTO
   target.
3. Trusted load proof: bounded read load showed zero errors at
   concurrency 10 and 25, but latency at 25 could not separate client
   network floor from server time, and host CPU and RAM were not
   observed. A stepped run from a client path with a known latency
   floor, watching host metrics, decides whether the current KVM 1
   sizing is proven for production or an upgrade is needed. A manual
   GitHub Actions load workflow for exactly this measurement is
   prepared locally but not yet pushed, because the GitHub integration
   cannot push workflow files; it needs a browser push, then stepped
   runs at concurrency 1, 10, and 25 while watching host metrics.
   Provisional verdict until then: stay on KVM 1 for launch
   conditionally, since the measured ceiling is several times the
   plausible peak demand of a small Siwa hotel.
4. Lighthouse mobile performance above 99 is not yet proven with a
   trusted measurement, and the final UX and UI pass is not closed.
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

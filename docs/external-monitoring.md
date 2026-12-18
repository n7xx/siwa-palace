# External (off-VPS) monitoring

The compose `monitor` service probes its stack every 5 minutes and
emails the owner on down and recovery transitions, but it shares the
VPS: if the whole host, its network, or DNS is lost, the monitor is
lost with it and no alert is sent.

`.github/workflows/uptime.yml` closes it with a scheduled GitHub
Actions probe every 15 minutes (plus manual dispatch):

- It runs the same `scripts/ops/health-check.mjs` against the
  production and staging homepages and rooms APIs (`HEALTH_URLS` in
  the workflow), including the TLS expiry warning, with three attempts
  30 seconds apart so a single transient failure does not page anyone.
  The staging Basic Auth password is sent to the staging host only;
  the health check never sends it to production.
- On repeated failure it opens (or comments on) one deduplicated
  `[uptime] Siwa Palace unreachable from off-VPS probe` issue and fails the
  run, so GitHub notifications carry the alert. The next successful
  probe closes the issue with a recovery note.
- Permissions are `contents: read` plus `issues: write` only. The only
  secret is optional `STAGING_ACCESS_PASSWORD` for private staging; no
  Resend key is involved.

Limits, stated plainly:

- GitHub cron is best-effort: runs can be delayed or dropped under
  load, so detection of whole-host loss is roughly 15 to 30 minutes,
  not the 5 minutes of the on-host monitor. This is a supplement.
- Scheduled workflows run only from the default branch, and GitHub
  disables them after 60 days without repository activity in public
  repositories. Re-enable from the Actions tab if that happens.
- Production cutover is done (2026-12-18) and `HEALTH_URLS` covers
  production and staging. If a hostname changes, update the workflow
  list in the same change.

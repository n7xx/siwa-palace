# External (off-VPS) monitoring

The compose `monitor` service probes staging every 5 minutes and emails
the owner on down and recovery transitions, but it shares the VPS: if
the whole host, its network, or DNS for the staging names is lost, the
monitor is lost with it and no alert is sent. `docs/operations.md`
recorded that gap as still open.

`.github/workflows/uptime.yml` closes it with a scheduled GitHub
Actions probe every 15 minutes (plus manual dispatch):

- It runs the same `scripts/ops/health-check.mjs` against the staging
  homepage and rooms API, including the TLS expiry warning, with three
  attempts 30 seconds apart so a single transient failure does not page
  anyone.
- On repeated failure it opens (or comments on) one deduplicated
  `[uptime] Staging unreachable from off-VPS probe` issue and fails the
  run, so GitHub notifications carry the alert. The next successful
  probe closes the issue with a recovery note.
- Permissions are `contents: read` plus `issues: write` only. The only
  secret is optional `STAGING_ACCESS_PASSWORD` for private staging; no
  Resend key and no production URLs are involved.

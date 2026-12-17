# Production cutover runbook

The ordered procedure for pointing `siwapalace.com` and
`www.siwapalace.com` at the independent stack, with a hard gate at
every step. A gate that fails stops the cutover; it is never skipped
because the window is short. Nothing in this document has been
executed against production DNS or data by writing it down: DNS
changes, the write freeze, and the go decision are owner actions.

Data premise (owner decision, reconfirm at step 1): current
Supabase/Lovable data is demo/QA only and is **not** migrated as
production data. If that premise changes, the ETL path in step 4 is
mandatory, not optional.

## Gate 0: prerequisites, all proven before the window is booked

- [ ] External encrypted backup exists, is verified
      (`scripts/ops/verify-backup.sh`), and a restore drill into a
      `_drill`/`_restore_test` database passed within the last
      30 days with `EXPECTED_FINGERPRINT_FILE` matching the source
      fingerprint (exact per-table counts and row checksums,
      `scripts/ops/db-fingerprint.sh`). Record `restore_seconds`;
      that is the RTO evidence, not an estimate.
- [ ] Staging is on the exact commit to be cut over, migrations
      applied through the normal runner, `/readyz` green, containers
      healthy, pool `waiting = 0`.
- [ ] Monitoring live both on-host (5-minute probe, email alerts)
      and off-VPS, with a down-and-recovery alert pair observed.
- [ ] Load evidence at expected launch traffic with host CPU/RAM
      observed, or an explicit owner decision to launch on KVM 1
      without it. Zero-5xx alone is not sizing proof.
- [ ] Email path proven live: a synthetic booking on staging
      delivered its confirmation, an invitation delivered and appears
      as a token-free `staff_invitation` row in Admin Emails, and the
      Resend webhook secret is configured so bounce or complaint events
      correlate by provider message id.
- [ ] Launch content decision recorded: real content entered, or
      the owner-approved labelled temporary content. No invented
      hotel facts, rates, or rooms either way.
- [ ] Rollback target recorded: the exact current DNS records for
      apex and `www` (type, value, TTL), captured from the registrar
      panel and from authoritative DNS, saved outside the VPS.
      If apex/`www` currently have no records, record that too:
      rollback then means removing the new records.

## Step 1: DNS TTL to 300, at least one old TTL before the window

1. Set TTL 300 (5 minutes) on the apex and `www` records that will
   change. If the records do not exist yet, create nothing yet;
   they are created at TTL 300 in step 5.
2. Wait at least the previous TTL before the cutover window so no
   resolver still holds a long-lived answer. A TTL lowered inside
   the window does not shorten caches already filled.
3. Verify from outside the VPS: authoritative answer shows
   TTL 300, and at least two public resolvers agree on the current
   (pre-cutover) values.
4. Reconfirm with the owner, in the window: data premise above,
   go/no-go, and who may call rollback.

Gate: TTL 300 verified externally, or the window moves. Cutting
over on a long TTL makes rollback propagation unbounded.

## Step 2: write freeze and final source fingerprint

1. Freeze writes on the source of truth being replaced (maintenance
   mode or stopping the old app). Reads may continue only if they
   cannot write.
2. Capture the source fingerprint under the freeze:

   ```sh
   FINGERPRINT_DATABASE_URL=<source, siwa_backup role> \
     scripts/ops/db-fingerprint.sh > cutover-source-fingerprint.txt
   ```

3. Take the final backup pair (database dump plus storage archive),
   verify it, and copy it off the VPS before proceeding.

Gate: fingerprint file non-empty, backup verified and off-host.
Any write after this point invalidates both; repeat the step.

## Step 3: target preparation

1. Run migrations on the target as `siwa_migrator` through the
   normal runner. Never edit an applied migration; a checksum
   mismatch aborts the run and the cutover.
2. Confirm role limits and pool budget: `siwa_runtime`
   CONNECTION LIMIT 20, `DB_POOL_MAX` unset or at most 9, so a
   rolling restart cannot saturate the role.
3. Start backend and web on the target without public DNS; check
   `/readyz` (migrations count, pool), then the staging hostname
   end to end.

## Step 4: data transfer (ETL) and checksum gate

Skip only under the reconfirmed demo/QA premise, and record the
skip in the cutover log. Otherwise:

1. Restore the final backup into the target (or run the reviewed
   ETL) while the freeze holds.
2. Fingerprint the target and compare mechanically:

   ```sh
   FINGERPRINT_DATABASE_URL=<target> \
   EXPECTED_FILE=cutover-source-fingerprint.txt \
     scripts/ops/db-fingerprint.sh
   ```

   Exclude only tables that are volatile by design and named in
   advance (`EXCLUDE_TABLES`, for example `session`); every
   exclusion is written in the cutover log with its reason.

3. Restore the storage archive into `STORAGE_ROOT` and confirm the
   object count matches the fingerprint's `storage_objects` rows.

Gate: fingerprint MATCH, exit code 0. A mismatch is a rollback
trigger, not a warning: stop, keep the freeze, diagnose from the
per-table diff the tool prints. Do not cut over and "fix it after".

## Step 5: smoke test on the target, before DNS moves

Against the staging hostname (same build, same database):

- [ ] Homepage, `/book`, rooms, destination render; no placeholder
      or invented content presented as real.
- [ ] Public availability and a synthetic booking complete;
      confirmation email arrives; the booking is then cancelled
      through the guest flow and the cancellation email arrives.
- [ ] Admin sign-in (Google), dashboard counts, reservation queue,
      contact inbox, email outbox log all answer.
- [ ] Contact form passes Turnstile and lands in the staff inbox.
- [ ] Gallery/room images load through signed storage URLs.
- [ ] Realtime (SSE) connects; a staff change appears without a
      manual refresh.
- [ ] `/healthz` and `/readyz` are not reachable from the public
      internet.

Gate: every box checked by a human or a recorded synthetic run.
Any failure stops here, where rollback is still free.

## Step 6: DNS switch

1. Create or update apex and `www` records to the target, TTL 300.
   Change nothing else in the zone in the same window (mail,
   Resend, and staging records stay untouched).
2. Verify authoritative answers first, then public resolvers,
   then the site over HTTPS on both hostnames (certificate valid
   for both, no mixed-content or redirect loop).
3. Point the off-VPS uptime probe at the production URLs in the
   same change window; keep probing staging too.
4. Lift the write freeze only after HTTPS smoke passes on the
   production hostname.

## Step 7: first hour watch and rollback triggers

Watch continuously for the first hour, then at the normal
5-minute monitoring cadence: public probe results, 5xx rate,
`/readyz` pool `waiting`, email outbox `failed` growth, container
restarts, disk and RAM on the VPS.

Roll back immediately, without a meeting, on any of:

- Production hostname unreachable or TLS-invalid for more than
  10 minutes after authoritative DNS is correct.
- Booking creation failing for real guests, or a confirmed booking
  with no row, no audit entry, or no outbox email.
- Admin unable to sign in or see the reservation queue.
- Data mismatch discovered against the step 4 fingerprint.
- Sustained pool `waiting > 0`, repeated backend restarts, or
  disk/RAM exhaustion on the VPS.

## Rollback procedure

1. Restore the DNS records recorded at Gate 0, TTL 300. With the
   TTL prepared in step 1, propagation is bounded by about
   5 minutes plus resolver slack; verify authoritative and public
   answers the same way as step 6.
2. Database: there are no down migrations. Before the first real
   production write, rollback is restore-from-backup or simply
   staying on the old stack. **The first real booking or content
   write on the new stack is the point of no return for a clean
   DNS-only rollback**: after it, rolling back also means exporting
   every row written since cutover (the fingerprint diff against
   step 4 names the tables; audit events name the rows) and
   replaying them into whichever system becomes authoritative, or
   forward-fixing on the new stack instead. Decide which, in the
   open, before lifting the freeze in step 6.
3. Keep the failed target running and untouched until the cause is
   understood; it is evidence, not clutter. Deleting the old
   Supabase/Lovable/Vercel services is a separate later decision
   after stable production operation and its own approval, never
   part of cutover day.
4. Write the cutover log entry either way: times, gate results,
   fingerprint files, DNS before/after, smoke results, and who
   called go or rollback.

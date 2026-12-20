# Content reset: safe fake-data cleanup

Operator tool for removing fake/test data before real content, rooms, and
photos are entered. It never runs on boot, never runs from the dashboard,
and deletes nothing by default.

Code: `backend/src/ops/content-reset.ts` (logic) and
`backend/src/content-reset.ts` (CLI, compiled to `dist/content-reset.js` in
the backend image). Tests: `backend/test/content-reset-unit.test.ts` and
`backend/test/content-reset.test.ts` (disposable-database end-to-end).

## Safety contract

- **Dry-run by default.** `inventory`, `plan`, `verify`, and `apply` without
  `--confirm` change nothing. Deletion requires
  `apply --confirm <manifest-sha256>` where the hash is the exact SHA-256 of
  the approved manifest file content (canonical JSON), printed by `plan`.
- **Backup bound into the manifest.** Inventory binds a `backup.sh`
  manifest (`manifest.txt`, format `siwa-backup-v1`) by SHA-256. Apply
  re-reads that file and refuses if it differs, if it has no
  `database.dump`, if storage objects exist but the backup has no
  `storage.tar.gz`, if the backup is more than 24h older than the
  inventory, or if the manifest is more than 24h old.
- **Preserved always:** the known production admins
  `nvshvvt@gmail.com` and `nashaatfathy878@gmail.com` (production apply
  refuses if either is missing or lacks the admin role), and exactly the
  Single (1), Double (2), and Triple (3) room categories. A plan that would
  delete them, or leave any other number of categories, is refused.
  Canonical categories are normalized in place: English name, occupancy,
  `archived=false`, `is_test=false`, photos/description/amenities/beds and
  discounts cleared, sort order 0/1/2. The `active` flag and
  `deposit_percent` are operational policy and are not touched.
- **Other Gmail users** are preserved and flagged in `plan.review` unless
  the operator allowlists them in `approvals.keepUserEmails` or explicitly
  lists their user id in `approvals.deleteUserIds`. A Gmail domain alone
  never makes an account a deletion candidate.
- **Real-looking reservations and payments** are preserved unless explicitly
  classified by id in `approvals.deleteReservationIds` /
  `approvals.deletePaymentIds`. Deleting a reservation explicitly while
  leaving its real-looking payment unclassified is refused; refund and
  original payments must be classified together. The same explicit-id rule
  applies to Tab receipts, active holds, published/approved content and
  FAQs, gallery categories, contact messages, support conversations, and
  email outbox rows (see `approvals` in the manifest).
- **Dependency conflicts refuse, never cascade silently.** If a preserved
  reservation/hold depends on a room, rate plan, or non-canonical category
  scheduled for deletion, or a preserved support conversation contains
  messages from a user scheduled for deletion, the plan lists the conflict
  and apply refuses until the operator classifies the row explicitly.
- **One transaction, drift-checked.** Apply locks every table
  (`SHARE ROW EXCLUSIVE`), re-inventories, and refuses on any count or
  reference-row drift from the manifest. Deletes run in dependency order
  (Tab allocations/receipts, payment links, payments, change requests,
  assignments, holds, reservations, blocks, rate plans, rooms, categories,
  support/contact/outbox/domain events, gallery, content, storage metadata,
  invitations and auth challenges, sessions/accounts/profiles/roles, users
  last), each delete count is checked against the plan, post-counts are
  checked against `expectedCountsAfter`, and any mismatch rolls back.
- **Roles.** Apply refuses `siwa_runtime` (append-only tables are not
  deletable by it) and `siwa_backup` (SELECT-only). Run it with the
  migrator/operator role: the CLI reads `CONTENT_RESET_DATABASE_URL`, else
  `MIGRATION_DATABASE_URL`.
- **Audit retained.** `audit_events` history is kept; one
  `ops.content_reset` event is appended with the manifest hash, backup id,
  deleted counts, and preserved admins/categories. No message bodies or
  secrets are written. Domain events emitted by delete/update triggers for
  the removed rows are deleted inside the same transaction (they describe
  the fake data); pre-existing preserved domain events stay, and the audit
  insert emits one fresh domain event.
- **Storage binaries** are not unlinked inside the database transaction.
  Apply deletes the metadata rows and reports the exact object keys. With
  `--storage-root` and `--storage-quarantine` it moves those files into the
  quarantine directory after commit (reversible); without them, quarantine
  the listed keys manually before deleting anything.
- **What is deleted by default** (all listed by id in the plan): fake-signal
  users (`.invalid`/`example.*` emails, test/synthetic/demo/probe names)
  with their sessions, accounts, profiles, roles, team credentials,
  passkeys, challenges, invitations, and verification rows; all physical
  rooms, rate plans, and inventory blocks (replaced by the new inventory);
  non-canonical/archived/test room categories; fake-signal or
  fake-dependent reservations, payments, Tab receipts/allocations, holds,
  contact messages, support conversations, and email outbox rows; all
  gallery items; draft/needs-verification site content and FAQs; storage
  objects referenced only by deleted rows or by nothing; domain events for
  deleted subjects/recipients.
- **What is preserved by default:** settings (`booking_settings`,
  `site_settings`, `notification_settings`), `bootstrap_state`,
  `schema_migrations`, audit history, gallery categories (taxonomy; delete
  only via `approvals.deleteGalleryCategoryIds`), pending real invitations,
  rate-limit/captcha transient rows, and everything flagged in
  `plan.review`.

## Procedure (Staging first, then Production)

Run each environment separately, end to end. Never reuse a Staging
manifest for Production. The backend image already contains the tool;
run it as a one-shot on the data network, for example through the migrate
service definition with a writable manifest directory mounted:

```sh
# Staging (use docker-compose.production.yml for production)
docker compose -f docker-compose.staging.yml run --rm --no-deps \
  -v "$PWD/content-reset-work:/work" \
  migrate node dist/content-reset.js <command> ...
```

The migrate service carries `MIGRATION_DATABASE_URL` (migrator role) and a
read-only root filesystem with `/tmp` writable; mount `/work` as above for
the manifest and backup manifest. For storage quarantine, also mount the
environment storage volume (`siwa-palace-staging-storage-data` or
`siwa-palace-production-storage-data`) at `/var/lib/siwa/storage`, e.g.
`-v siwa-palace-staging-storage-data:/var/lib/siwa/storage`, put the
quarantine directory under `/work`, and pass `--storage-root
/var/lib/siwa/storage --storage-quarantine /work/storage-quarantine-<env>`.
Without those flags apply still commits the database cleanup and lists the
object keys to quarantine manually.

1. **Freeze writes** for the environment (maintenance window; stop or pause
   the web/backend writers). Record environment, deployed commit, database
   name, and time.
2. **Fresh backup pair** with `scripts/ops/backup.sh` (database dump as
   `siwa_backup` plus `STORAGE_DIR` archive), then
   `scripts/ops/verify-backup.sh <backup-dir>`. Keep the backup directory;
   its `manifest.txt` is bound into the reset manifest. A restore drill
   into a disposable database is strongly recommended before Production.
3. **Inventory** (read-only):

   ```sh
   node dist/content-reset.js inventory --env staging \
     --backup-manifest /work/<backup-dir>/manifest.txt \
     --backup-id <backup-dir-name> \
     --out /work/manifest-staging.json
   ```

4. **Review and approve.** The manifest contains guest names/emails and
   other reference data (no tokens, passwords, or message bodies): keep it
   outside Git with restrictive permissions and delete it when the cleanup
   is verified and the backup retention decision is made. Read `counts`
   and `rows` in the manifest. Fill
   `approvals`: allowlist every real Gmail to keep
   (`keepUserEmails`), and list by id anything real-looking that must go
   (users, reservations, payments, receipts, holds, published content,
   gallery categories, messages, conversations, outbox). Anything left
   ambiguous stays preserved and appears in `plan.review`.
5. **Plan** (offline, no database needed). Fix every `errors` entry; read
   `review`, `deleteCounts`, and `expectedCountsAfter`. Note
   `manifestSha256`:

   ```sh
   node dist/content-reset.js plan --manifest /work/manifest-staging.json
   ```

6. **Dry-run apply** (connects, locks nothing, deletes nothing, checks
   drift):

   ```sh
   node dist/content-reset.js apply --env staging \
     --manifest /work/manifest-staging.json
   ```

7. **Apply** with the exact hash from step 5. Production additionally
   requires `--maintenance-confirmed`:

   ```sh
   node dist/content-reset.js apply --env staging \
     --manifest /work/manifest-staging.json \
     --confirm <manifest-sha256> \
     --backup-manifest /work/<backup-dir>/manifest.txt \
     --storage-root /var/lib/siwa/storage \
     --storage-quarantine /work/storage-quarantine-staging
   ```

   Save the JSON output; it is the deletion receipt (deleted counts,
   preserved review list, quarantined/missing storage files).

8. **Verify immediately**, before creating the new rooms/content (verify
   compares exact post-counts with the manifest plan):

   ```sh
   node dist/content-reset.js verify --env staging \
     --manifest /work/manifest-staging.json
   ```

   Then check the public site, rooms, and gallery, dashboard counts, and
   login for both preserved admins.

9. **Repeat for Production** with its own backup, inventory, approvals,
   plan, dry-run, apply (`--maintenance-confirmed`), and verify. Only
   after Production verify passes should the new rooms, rates, photos, and
   content be entered, and quarantined storage files deleted (after the
   retention the owner chooses).

If any step refuses (drift, conflict, missing backup, hash mismatch), stop,
fix the cause, and restart from the backup/inventory step for that
environment. Do not edit counts or rows in a manifest to force a pass:
apply re-inventories and will refuse on the mismatch.

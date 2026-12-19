-- 0028: soft archive for finished reservations.
--
-- Archiving hides a cancelled/expired/payment-failed reservation with no
-- payment records from the dashboard working lists. The row is never
-- deleted: guest, price, audit and history stay intact and the Archived
-- list can still show it. The API enforces the no-payments and
-- finished-status rules inside the archive transaction; these columns
-- only record when and by whom it was archived.

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by text REFERENCES "user"(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS reservations_archived_at_idx
  ON reservations(archived_at)
  WHERE archived_at IS NOT NULL;

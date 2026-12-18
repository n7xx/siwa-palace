-- Tab Semi Auto: staff-created Advance Booking links, verified manually.
-- No Tab API, script, URL pattern, credential, or live-payment activation.
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS payment_due_at timestamptz;
CREATE INDEX IF NOT EXISTS reservations_awaiting_payment_due_idx
  ON reservations (payment_due_at)
  WHERE status = 'awaiting_payment' AND payment_due_at IS NOT NULL;
-- A provider reference identifies one financial record. Empty legacy values
-- stay exempt; non-empty references cannot be recorded twice.
CREATE UNIQUE INDEX IF NOT EXISTS payments_external_reference_unique_idx
  ON payments (external_reference)
  WHERE external_reference IS NOT NULL AND external_reference <> '';

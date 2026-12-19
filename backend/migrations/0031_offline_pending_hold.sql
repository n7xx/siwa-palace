-- 0031: offline pending reservations are a time-boxed hold (Instinct #98).
--
-- A staff-created (offline) reservation left in 'pending' used to block its
-- exact room forever. It now gets a deadline in the existing
-- reservations.payment_due_at column, set at creation from
-- booking_settings.offline_pending_hold_hours (default 24 hours, the same
-- default the awaiting_payment deadline already used; the checkout
-- hold_minutes setting is a different, much shorter policy and is not
-- reused). The maintenance expiry that already ends unpaid
-- awaiting_payment reservations also ends staff pending reservations past
-- this deadline, freeing availability and writing an audit row.
--
-- Existing staff pending rows get one full default window from the moment
-- this migration runs, never a deadline already in the past, so deploying
-- cannot instantly expire a booking staff are still working on. The
-- deadline is visible in the dashboard from then on.
--
-- NOTE for the instinct-integration merge: that branch already carries
-- 0031-0034, so renumber this file to the next free prefix there. The SQL
-- itself is idempotent and order-independent.

ALTER TABLE booking_settings
  ADD COLUMN IF NOT EXISTS offline_pending_hold_hours integer NOT NULL DEFAULT 24;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'booking_settings_offline_pending_hold_hours_range'
  ) THEN
    ALTER TABLE booking_settings
      ADD CONSTRAINT booking_settings_offline_pending_hold_hours_range
      CHECK (offline_pending_hold_hours BETWEEN 1 AND 168);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS reservations_offline_pending_due_idx
  ON reservations (payment_due_at)
  WHERE status = 'pending' AND source = 'staff' AND payment_due_at IS NOT NULL;

UPDATE reservations
   SET payment_due_at = now() + interval '24 hours', updated_at = now()
 WHERE source = 'staff' AND status = 'pending' AND payment_due_at IS NULL;

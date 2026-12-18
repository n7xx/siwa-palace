-- 0021: first-class offline/manual booking channels.
-- Messenger, WhatsApp, walk-in and OTA reservations use the same exact-room
-- inventory and payment ledger as website reservations. The channel and the
-- external channel reference are structured data, not notes text, so staff
-- can search, reconcile accounts, and cannot enter the same active OTA
-- booking twice. Offline guests may have a phone or channel reference
-- without an email address.

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS source_channel text NOT NULL DEFAULT 'website',
  ADD COLUMN IF NOT EXISTS external_reference text,
  ADD COLUMN IF NOT EXISTS commission_minor bigint NOT NULL DEFAULT 0;

-- Backfill the old staff note prefixes where they are unambiguous.
UPDATE reservations
   SET source_channel = CASE
     WHEN notes LIKE '[phone]%' THEN 'phone'
     WHEN notes LIKE '[walk-in]%' THEN 'walk_in'
     WHEN notes LIKE '[email]%' THEN 'email'
     WHEN source = 'staff' THEN 'other'
     ELSE 'website'
   END
 WHERE source_channel = 'website';

DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'reservations'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%guest_email%'
  LOOP
    EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE reservations
  ALTER COLUMN guest_email DROP NOT NULL,
  ADD CONSTRAINT reservations_guest_email_check
    CHECK (
      guest_email IS NULL
      OR (char_length(guest_email) BETWEEN 3 AND 254 AND guest_email = lower(guest_email))
    ),
  ADD CONSTRAINT reservations_source_channel_check
    CHECK (source_channel IN (
      'website', 'phone', 'walk_in', 'email', 'messenger', 'whatsapp',
      'booking_com', 'expedia', 'other'
    )),
  ADD CONSTRAINT reservations_external_reference_check
    CHECK (external_reference IS NULL OR char_length(trim(external_reference)) BETWEEN 1 AND 120),
  ADD CONSTRAINT reservations_commission_minor_check
    CHECK (commission_minor >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS reservations_active_external_reference_uidx
  ON reservations (source_channel, lower(trim(external_reference)))
  WHERE external_reference IS NOT NULL
    AND trim(external_reference) <> ''
    AND status IN ('pending', 'awaiting_payment', 'confirmed');

CREATE INDEX IF NOT EXISTS reservations_source_channel_created_idx
  ON reservations (source_channel, created_at DESC);

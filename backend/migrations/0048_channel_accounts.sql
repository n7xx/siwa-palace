-- 0048: channel accounts. Editable per-channel settings (commission and
-- collection terms start empty and are owner-entered), Instagram as a
-- source channel, and per-reservation collection tracking.
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_source_channel_check;
ALTER TABLE reservations
  ADD CONSTRAINT reservations_source_channel_check
    CHECK (source_channel IN (
      'website', 'phone', 'walk_in', 'email', 'messenger', 'whatsapp',
      'instagram', 'booking_com', 'expedia', 'other'
    )),
  ADD COLUMN IF NOT EXISTS commission_percent numeric,
  ADD COLUMN IF NOT EXISTS collection_method text NOT NULL DEFAULT 'property',
  ADD COLUMN IF NOT EXISTS payout_due_date date,
  ADD COLUMN IF NOT EXISTS payout_received_at timestamptz,
  ADD CONSTRAINT reservations_commission_percent_check
    CHECK (commission_percent IS NULL OR (commission_percent >= 0 AND commission_percent <= 100)),
  ADD CONSTRAINT reservations_collection_method_check
    CHECK (collection_method IN ('property', 'platform', 'virtual_card', 'bank_transfer'));

CREATE TABLE IF NOT EXISTS channel_settings (
  channel text PRIMARY KEY CHECK (channel IN (
    'website', 'phone', 'walk_in', 'email', 'messenger', 'whatsapp',
    'instagram', 'booking_com', 'expedia', 'other'
  )),
  commission_percent numeric CHECK (
    commission_percent IS NULL OR (commission_percent >= 0 AND commission_percent <= 100)
  ),
  collection_method text NOT NULL DEFAULT 'property'
    CHECK (collection_method IN ('property', 'platform', 'virtual_card', 'bank_transfer')),
  payout_days integer CHECK (payout_days IS NULL OR (payout_days >= 0 AND payout_days <= 365)),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'EGP', 'EUR', 'GBP')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO channel_settings (channel) VALUES
  ('website'), ('phone'), ('walk_in'), ('email'), ('messenger'),
  ('whatsapp'), ('instagram'), ('booking_com'), ('expedia'), ('other')
ON CONFLICT (channel) DO NOTHING;

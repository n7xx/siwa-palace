-- Tab payment link delivery: one current link per reservation, queued to
-- the verified account email and shown in that account at the same commit.
CREATE TABLE reservation_payment_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id text NOT NULL UNIQUE REFERENCES reservations(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'tab' CHECK (provider = 'tab'),
  url text NOT NULL CHECK (char_length(url) BETWEEN 12 AND 2048),
  attached_by text NOT NULL,
  attached_at timestamptz NOT NULL DEFAULT now(),
  last_sent_by text,
  last_sent_at timestamptz,
  send_count integer NOT NULL DEFAULT 0 CHECK (send_count >= 0),
  last_email_outbox_id uuid REFERENCES email_outbox(id) ON DELETE SET NULL,
  last_idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reservation_payment_links_reservation_idx
  ON reservation_payment_links (reservation_id);

-- Customer-targeted realtime events. recipient_user_id is mandatory for
-- the customer audience and forbidden for broadcast audiences.
ALTER TABLE domain_events
  ADD COLUMN recipient_user_id text REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE domain_events DROP CONSTRAINT domain_events_audience_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_audience_check
  CHECK (audience IN ('public', 'staff', 'admin', 'customer'));
ALTER TABLE domain_events DROP CONSTRAINT domain_events_action_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_action_check
  CHECK (action IN ('created', 'updated', 'deleted', 'changed', 'sent'));
ALTER TABLE domain_events ADD CONSTRAINT domain_events_recipient_check CHECK (
  (audience = 'customer' AND recipient_user_id IS NOT NULL)
  OR (audience <> 'customer' AND recipient_user_id IS NULL)
);
CREATE INDEX domain_events_recipient_id_idx
  ON domain_events (recipient_user_id, id) WHERE audience = 'customer';

REVOKE ALL ON reservation_payment_links FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON reservation_payment_links TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON reservation_payment_links TO siwa_backup;
  END IF;
END $$;

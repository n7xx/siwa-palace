-- Staff can message a booking guest inside their account: the message
-- lives in the customer's support conversation and is tagged with the
-- reservation it belongs to, so the booking detail can show its thread.
ALTER TABLE support_messages
  ADD COLUMN IF NOT EXISTS reservation_id text
    REFERENCES reservations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS support_messages_reservation_idx
  ON support_messages (reservation_id, seq)
  WHERE reservation_id IS NOT NULL;

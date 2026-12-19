-- 0031: guest cancellation / date-change requests from /manage.
--
-- A guest request never changes the reservation by itself: management
-- reviews it in the dashboard inbox (a contact_messages row is written in
-- the same transaction) and only then cancels or reschedules through the
-- existing staff/admin paths. No cancellation fee or policy is recorded
-- here, because none is configured in the system; the price figures on a
-- date-change request are the server quote at request time, for review.
-- One pending request per reservation and kind; a repeat submission
-- returns the existing request instead of duplicating inbox work.

CREATE TABLE IF NOT EXISTS reservation_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id text NOT NULL REFERENCES reservations(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('cancellation', 'date_change')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'handled', 'rejected')),
  proof_kind text NOT NULL CHECK (proof_kind IN ('email', 'signed_link')),
  client_request_id uuid NOT NULL UNIQUE,
  requested_check_in date,
  requested_check_out date,
  available boolean,
  old_total_minor bigint,
  new_total_minor bigint,
  price_difference_minor bigint,
  contact_message_id uuid REFERENCES contact_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'cancellation' AND requested_check_in IS NULL AND requested_check_out IS NULL)
    OR
    (kind = 'date_change' AND requested_check_in IS NOT NULL
      AND requested_check_out IS NOT NULL AND requested_check_out > requested_check_in)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS reservation_change_requests_pending_unique
  ON reservation_change_requests (reservation_id, kind)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS reservation_change_requests_reservation_idx
  ON reservation_change_requests (reservation_id, created_at DESC);

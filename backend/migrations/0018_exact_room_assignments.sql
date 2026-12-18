-- Exact physical-room assignments frozen at hold/reservation creation.
-- A website customer chooses a room category/rate; the server immediately
-- binds that many specific in-service rooms from the same category. Staff
-- and admins cannot later swap the customer's rooms through the API.
CREATE TABLE reservation_room_assignments (
  reservation_id text NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  room_id text NOT NULL REFERENCES physical_rooms(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (reservation_id, room_id)
);
CREATE INDEX reservation_room_assignments_room_idx
  ON reservation_room_assignments(room_id, reservation_id);

CREATE TABLE inventory_hold_room_assignments (
  hold_id uuid NOT NULL REFERENCES inventory_holds(id) ON DELETE CASCADE,
  room_id text NOT NULL REFERENCES physical_rooms(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hold_id, room_id)
);
CREATE INDEX inventory_hold_room_assignments_room_idx
  ON inventory_hold_room_assignments(room_id, hold_id);

INSERT INTO reservation_room_assignments (reservation_id, room_id)
SELECT id, room_id FROM reservations WHERE room_id IS NOT NULL
ON CONFLICT DO NOTHING;

REVOKE ALL ON reservation_room_assignments, inventory_hold_room_assignments FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, DELETE ON reservation_room_assignments,
      inventory_hold_room_assignments TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON reservation_room_assignments,
      inventory_hold_room_assignments TO siwa_backup;
  END IF;
END $$;

-- 0022: database-level exact-room allocation guard.
--
-- Website holds/reservations and offline staff reservations already share
-- createReservation/createHold and serialize on a category advisory lock.
-- That is necessary for category-count availability, but it is not the last
-- line of defense for a physical room: secondary assigned rooms, inventory
-- blocks, reschedules, and status reactivations do not all enter through
-- that one code path. These triggers make PostgreSQL itself serialize every
-- allocation mutation per exact room and reject any overlapping blocking
-- reservation, unexpired hold, or inventory block. A transaction that loses
-- the race therefore cannot commit a double booking, even if an application
-- path forgets the category lock.
--
-- Lock order in application paths remains category lock first, then exact
-- room locks in room-id order. The room lock is transaction-scoped, so the
-- conflict check and the write it protects commit or roll back together.

CREATE OR REPLACE FUNCTION siwa_lock_room_allocation(p_room_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('siwa-room-allocation:' || p_room_id, 727022)
  );
END;
$$;

CREATE OR REPLACE FUNCTION siwa_assert_room_allocation_free(
  p_room_id text,
  p_start_date date,
  p_end_date date,
  p_exclude_reservation_id text DEFAULT NULL,
  p_exclude_hold_id uuid DEFAULT NULL,
  p_exclude_block_id text DEFAULT NULL,
  p_allow_reservation_overlap boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_converting_hold_id uuid;
BEGIN
  -- Hold conversion inserts the reservation before it can point the hold at
  -- that reservation. createReservation sets this transaction-local value
  -- only after validating the hold token/owner, so the guard does not treat
  -- the customer's own held room as a competing allocation. Every other
  -- active hold still conflicts.
  IF current_setting('siwa.converting_hold_id', true)
       ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_converting_hold_id :=
      current_setting('siwa.converting_hold_id', true)::uuid;
  END IF;

  PERFORM siwa_lock_room_allocation(p_room_id);

  IF (NOT p_allow_reservation_overlap AND EXISTS (
    SELECT 1
      FROM reservations r
     WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed')
       AND r.check_in < p_end_date
       AND p_start_date < r.check_out
       AND r.id IS DISTINCT FROM p_exclude_reservation_id
       AND (
         r.room_id = p_room_id
         OR EXISTS (
           SELECT 1
             FROM reservation_room_assignments a
            WHERE a.reservation_id = r.id
              AND a.room_id = p_room_id
         )
       )
  )) OR EXISTS (
    SELECT 1
      FROM inventory_holds h
      JOIN inventory_hold_room_assignments a ON a.hold_id = h.id
     WHERE a.room_id = p_room_id
       AND h.status = 'active'
       AND h.expires_at > now()
       AND h.check_in < p_end_date
       AND p_start_date < h.check_out
       AND h.id IS DISTINCT FROM COALESCE(p_exclude_hold_id, v_converting_hold_id)
  ) OR EXISTS (
    SELECT 1
      FROM inventory_blocks b
     WHERE b.room_id = p_room_id
       AND b.start_date < p_end_date
       AND p_start_date < b.end_date
       AND b.id IS DISTINCT FROM p_exclude_block_id
  ) THEN
    RAISE EXCEPTION 'room_allocation_conflict'
      USING ERRCODE = 'exclusion_violation',
            CONSTRAINT = 'room_allocation_no_overlap';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION siwa_guard_reservation_room_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_check_in date;
  v_check_out date;
BEGIN
  SELECT status, check_in, check_out
    INTO v_status, v_check_in, v_check_out
    FROM reservations
   WHERE id = NEW.reservation_id;

  -- A missing parent is left to the foreign key. Non-blocking reservations
  -- keep their historical assignment without holding inventory; the
  -- reservation trigger rechecks if they later become blocking again.
  IF FOUND AND v_status IN ('pending', 'awaiting_payment', 'confirmed') THEN
    PERFORM siwa_assert_room_allocation_free(
      NEW.room_id, v_check_in, v_check_out, NEW.reservation_id, NULL, NULL
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservation_room_assignments_allocation_guard
  ON reservation_room_assignments;
CREATE TRIGGER reservation_room_assignments_allocation_guard
  BEFORE INSERT OR UPDATE OF reservation_id, room_id
  ON reservation_room_assignments
  FOR EACH ROW
  EXECUTE FUNCTION siwa_guard_reservation_room_assignment();

CREATE OR REPLACE FUNCTION siwa_guard_hold_room_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_expires_at timestamptz;
  v_check_in date;
  v_check_out date;
BEGIN
  SELECT status, expires_at, check_in, check_out
    INTO v_status, v_expires_at, v_check_in, v_check_out
    FROM inventory_holds
   WHERE id = NEW.hold_id;

  IF FOUND AND v_status = 'active' AND v_expires_at > now() THEN
    PERFORM siwa_assert_room_allocation_free(
      NEW.room_id, v_check_in, v_check_out, NULL, NEW.hold_id, NULL
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inventory_hold_room_assignments_allocation_guard
  ON inventory_hold_room_assignments;
CREATE TRIGGER inventory_hold_room_assignments_allocation_guard
  BEFORE INSERT OR UPDATE OF hold_id, room_id
  ON inventory_hold_room_assignments
  FOR EACH ROW
  EXECUTE FUNCTION siwa_guard_hold_room_assignment();

CREATE OR REPLACE FUNCTION siwa_guard_inventory_block_allocation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- A maintenance block may be recorded over an already-sold room (legacy
  -- availability already de-duplicates that overlap); it must never cover
  -- an unexpired checkout hold or another block, because that would steal
  -- inventory a customer is actively converting.
  PERFORM siwa_assert_room_allocation_free(
    NEW.room_id, NEW.start_date, NEW.end_date, NULL, NULL, NEW.id, true
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inventory_blocks_allocation_guard
  ON inventory_blocks;
CREATE TRIGGER inventory_blocks_allocation_guard
  BEFORE INSERT OR UPDATE OF room_id, start_date, end_date
  ON inventory_blocks
  FOR EACH ROW
  EXECUTE FUNCTION siwa_guard_inventory_block_allocation();

CREATE OR REPLACE FUNCTION siwa_guard_reservation_allocation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_room_id text;
BEGIN
  IF NEW.status NOT IN ('pending', 'awaiting_payment', 'confirmed') THEN
    RETURN NEW;
  END IF;

  -- Lock/check the primary room and every assigned room in one stable
  -- order. On INSERT the assignments do not exist yet; their own trigger
  -- checks each secondary room when it is written. On UPDATE this catches
  -- reschedules and reactivations (for example payment_failed ->
  -- awaiting_payment) that do not rewrite assignment rows.
  FOR v_room_id IN
    SELECT room_id
      FROM (
        SELECT NEW.room_id AS room_id WHERE NEW.room_id IS NOT NULL
        UNION
        SELECT a.room_id
          FROM reservation_room_assignments a
         WHERE a.reservation_id = NEW.id
      ) rooms
     ORDER BY room_id
  LOOP
    PERFORM siwa_assert_room_allocation_free(
      v_room_id, NEW.check_in, NEW.check_out, NEW.id, NULL, NULL
    );
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservations_allocation_guard
  ON reservations;
CREATE TRIGGER reservations_allocation_guard
  BEFORE INSERT OR UPDATE OF check_in, check_out, status, room_id
  ON reservations
  FOR EACH ROW
  EXECUTE FUNCTION siwa_guard_reservation_allocation();

CREATE OR REPLACE FUNCTION siwa_guard_hold_allocation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_room_id text;
BEGIN
  IF NEW.status <> 'active' OR NEW.expires_at <= now() THEN
    RETURN NEW;
  END IF;

  FOR v_room_id IN
    SELECT a.room_id
      FROM inventory_hold_room_assignments a
     WHERE a.hold_id = NEW.id
     ORDER BY a.room_id
  LOOP
    PERFORM siwa_assert_room_allocation_free(
      v_room_id, NEW.check_in, NEW.check_out, NULL, NEW.id, NULL
    );
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inventory_holds_allocation_guard
  ON inventory_holds;
CREATE TRIGGER inventory_holds_allocation_guard
  BEFORE UPDATE OF check_in, check_out, status, expires_at
  ON inventory_holds
  FOR EACH ROW
  EXECUTE FUNCTION siwa_guard_hold_allocation();

REVOKE ALL ON FUNCTION siwa_lock_room_allocation(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_assert_room_allocation_free(text, date, date, text, uuid, text, boolean)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_guard_reservation_room_assignment() FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_guard_hold_room_assignment() FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_guard_inventory_block_allocation() FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_guard_reservation_allocation() FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_guard_hold_allocation() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT EXECUTE ON FUNCTION siwa_lock_room_allocation(text) TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION
      siwa_assert_room_allocation_free(text, date, date, text, uuid, text, boolean)
      TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION siwa_guard_reservation_room_assignment()
      TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION siwa_guard_hold_room_assignment()
      TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION siwa_guard_inventory_block_allocation()
      TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION siwa_guard_reservation_allocation()
      TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION siwa_guard_hold_allocation()
      TO siwa_runtime;
  END IF;
END $$;

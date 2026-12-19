-- 0025: room-category discount windows, scoped manual closures, and a
-- guarded rename of seeded/demo category labels.
--
-- Discount semantics: discount_percent applies to stay nights whose date is
-- inside [discount_start_date, discount_end_date] INCLUSIVE on both ends.
-- A zero percent means no discount and both dates must be NULL, so a stale
-- window can never silently reactivate.
--
-- Closure semantics: inventory_blocks keeps its hotel-night interval
-- [start_date, end_date): the room/category/property is closed for nights
-- from start_date and reopens on end_date. Scope says what is closed:
-- one physical room, every room in a category, or all rooms. Existing rows
-- are room-scoped.

ALTER TABLE room_categories
  ADD COLUMN IF NOT EXISTS discount_percent numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_start_date date,
  ADD COLUMN IF NOT EXISTS discount_end_date date;

ALTER TABLE room_categories
  DROP CONSTRAINT IF EXISTS room_categories_discount_window;
ALTER TABLE room_categories
  ADD CONSTRAINT room_categories_discount_window CHECK (
    (discount_percent = 0
      AND discount_start_date IS NULL
      AND discount_end_date IS NULL)
    OR (discount_percent > 0 AND discount_percent <= 100
      AND discount_start_date IS NOT NULL
      AND discount_end_date IS NOT NULL
      AND discount_end_date >= discount_start_date)
  );

ALTER TABLE inventory_blocks
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'room',
  ADD COLUMN IF NOT EXISTS category_id text
    REFERENCES room_categories(id) ON DELETE CASCADE;
ALTER TABLE inventory_blocks ALTER COLUMN room_id DROP NOT NULL;

ALTER TABLE inventory_blocks
  DROP CONSTRAINT IF EXISTS inventory_blocks_scope_shape;
ALTER TABLE inventory_blocks
  ADD CONSTRAINT inventory_blocks_scope_shape CHECK (
    (scope = 'room' AND room_id IS NOT NULL AND category_id IS NULL)
    OR (scope = 'category' AND room_id IS NULL AND category_id IS NOT NULL)
    OR (scope = 'all' AND room_id IS NULL AND category_id IS NULL)
  );
CREATE INDEX IF NOT EXISTS inventory_blocks_category_dates_idx
  ON inventory_blocks(category_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS inventory_blocks_scope_dates_idx
  ON inventory_blocks(scope, start_date, end_date);

-- The allocation guard from 0022 only knew room-scoped blocks. A category
-- or all-rooms closure must also stop exact-room assignment, and a new
-- closure must not steal a room a guest is holding. Rewriting the two
-- functions keeps every existing trigger; only the block predicate widens.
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
  v_category_id text;
BEGIN
  IF current_setting('siwa.converting_hold_id', true)
       ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_converting_hold_id :=
      current_setting('siwa.converting_hold_id', true)::uuid;
  END IF;

  PERFORM siwa_lock_room_allocation(p_room_id);
  SELECT category_id INTO v_category_id FROM physical_rooms WHERE id = p_room_id;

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
     WHERE (b.room_id = p_room_id
            OR (b.scope = 'category' AND b.category_id = v_category_id)
            OR b.scope = 'all')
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

-- A category/all closure has no single room to lock: check every sellable
-- room it covers against unexpired holds (and, for a room closure, the
-- original rule). Overlap with an already-sold reservation stays allowed,
-- matching 0022: closing dates never cancels a booking, it only stops new
-- sales. Overlap with another closure is refused by the API conflict check;
-- the trigger also refuses it here so no write path can double-close.
CREATE OR REPLACE FUNCTION siwa_guard_inventory_block_allocation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_room_id text;
BEGIN
  FOR v_room_id IN
    SELECT pr.id
      FROM physical_rooms pr
     WHERE (NEW.scope = 'room' AND pr.id = NEW.room_id)
        OR (NEW.scope = 'category' AND pr.category_id = NEW.category_id)
        OR NEW.scope = 'all'
     ORDER BY pr.id
  LOOP
    PERFORM siwa_assert_room_allocation_free(
      v_room_id, NEW.start_date, NEW.end_date, NULL, NULL, NEW.id, true
    );
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inventory_blocks_allocation_guard ON inventory_blocks;
CREATE TRIGGER inventory_blocks_allocation_guard
  BEFORE INSERT OR UPDATE OF room_id, category_id, scope, start_date, end_date
  ON inventory_blocks
  FOR EACH ROW
  EXECUTE FUNCTION siwa_guard_inventory_block_allocation();

REVOKE ALL ON FUNCTION siwa_assert_room_allocation_free(text, date, date, text, uuid, text, boolean)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION siwa_guard_inventory_block_allocation() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT EXECUTE ON FUNCTION
      siwa_assert_room_allocation_free(text, date, date, text, uuid, text, boolean)
      TO siwa_runtime;
    GRANT EXECUTE ON FUNCTION siwa_guard_inventory_block_allocation()
      TO siwa_runtime;
  END IF;
END $$;

-- Guarded rename of seeded/demo category labels to the real Single /
-- Double / Triple names. A row is renamed only when ALL of these hold:
--   * its English name is a known seeded label ("Single room", "Double
--     room", "Triple room") or an obvious demo/sample/test label;
--   * its max_occupancy is exactly 1, 2 or 3, which picks the target name;
--   * it is the only such candidate for that target (two Double-sized demo
--     categories are ambiguous, so neither is guessed at);
--   * no other active category already carries the target English name.
-- Inventory, prices, descriptions and every other field are untouched, and
-- no category is created or deleted. When the guards do not hold this is a
-- no-op and the owner renames by hand in the dashboard.
WITH candidates AS (
  SELECT c.id,
         CASE c.max_occupancy
           WHEN 1 THEN 'Single'
           WHEN 2 THEN 'Double'
           WHEN 3 THEN 'Triple'
         END AS target_en
    FROM room_categories c
   WHERE c.max_occupancy IN (1, 2, 3)
     AND lower(btrim(coalesce(c.name ->> 'en', ''))) ~
         '^(single|double|triple) room$|^(demo|sample|test|seeded)([[:space:]-]|$)|[[:space:]](demo|sample|test)$'
),
unique_candidates AS (
  SELECT id, target_en
    FROM candidates
   WHERE target_en IN (
     SELECT target_en FROM candidates GROUP BY target_en HAVING count(*) = 1
   )
)
UPDATE room_categories c
   SET name = c.name || CASE u.target_en
         WHEN 'Single' THEN jsonb_build_object(
           'en', 'Single', 'ar', 'مفردة', 'fr', 'Simple', 'de', 'Einzelzimmer',
           'it', 'Singola', 'es', 'Individual', 'ru', 'Одноместный')
         WHEN 'Double' THEN jsonb_build_object(
           'en', 'Double', 'ar', 'مزدوجة', 'fr', 'Double', 'de', 'Doppelzimmer',
           'it', 'Doppia', 'es', 'Doble', 'ru', 'Двухместный')
         ELSE jsonb_build_object(
           'en', 'Triple', 'ar', 'ثلاثية', 'fr', 'Triple', 'de', 'Dreibettzimmer',
           'it', 'Tripla', 'es', 'Triple', 'ru', 'Трёхместный')
       END,
       updated_at = now()
  FROM unique_candidates u
 WHERE c.id = u.id
   AND NOT EXISTS (
     SELECT 1 FROM room_categories other
      WHERE other.id <> c.id
        AND other.active = true
        AND lower(btrim(coalesce(other.name ->> 'en', ''))) = lower(u.target_en)
   );

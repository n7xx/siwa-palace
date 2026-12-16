-- 0006: U15A inventory identity guards.
--
-- Physical room labels are operational identifiers and must be unique after
-- trimming/case-folding. Category English names are likewise unique while a
-- category is active; the API also checks every localized name before write.
--
-- Staging validation created duplicate active probe categories with no rooms,
-- rate plans, or reservations. Deactivate only those empty duplicates before
-- adding the index so the migration is safe on the existing staging volume.
-- Categories with inventory or booking history are never changed here; if
-- such duplicates exist, index creation fails closed for operator review.

WITH ranked AS (
  SELECT
    c.id,
    row_number() OVER (
      PARTITION BY lower(btrim(c.name ->> 'en'))
      ORDER BY
        (EXISTS (SELECT 1 FROM physical_rooms r WHERE r.category_id = c.id)
          OR EXISTS (SELECT 1 FROM rate_plans p WHERE p.category_id = c.id)
          OR EXISTS (SELECT 1 FROM reservations v WHERE v.category_id = c.id)) DESC,
        c.created_at,
        c.id
    ) AS duplicate_rank,
    NOT EXISTS (SELECT 1 FROM physical_rooms r WHERE r.category_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM rate_plans p WHERE p.category_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM reservations v WHERE v.category_id = c.id) AS is_empty
  FROM room_categories c
  WHERE c.active = true
    AND btrim(coalesce(c.name ->> 'en', '')) <> '' 
)
UPDATE room_categories c
SET active = false, updated_at = now()
FROM ranked
WHERE c.id = ranked.id
  AND ranked.duplicate_rank > 1
  AND ranked.is_empty;

CREATE UNIQUE INDEX physical_rooms_label_normalized_unique
  ON physical_rooms (lower(btrim(label)))
  WHERE btrim(label) <> '';

CREATE UNIQUE INDEX room_categories_name_en_active_unique
  ON room_categories (lower(btrim(name ->> 'en')))
  WHERE active = true
    AND btrim(coalesce(name ->> 'en', '')) <> '';

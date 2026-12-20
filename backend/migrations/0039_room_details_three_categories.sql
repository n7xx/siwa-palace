-- The hotel has exactly three room categories: Single, Double and Triple.
-- Every other historical/test category is archived and deactivated, never
-- deleted, so rooms, rate plans, reservations and audit history keep their
-- references. If duplicates of a canonical name exist, the row carrying
-- inventory/history (then the oldest row) stays canonical and the rest are
-- archived the same way.
ALTER TABLE room_categories
  ADD COLUMN archived boolean NOT NULL DEFAULT false;

ALTER TABLE physical_rooms
  ADD COLUMN description jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN amenities text[] NOT NULL DEFAULT '{}',
  ADD COLUMN photos text[] NOT NULL DEFAULT '{}',
  ADD COLUMN beds text NOT NULL DEFAULT '',
  ADD COLUMN size_sqm numeric(8,2),
  ADD COLUMN floor_label text NOT NULL DEFAULT '',
  ADD COLUMN view_label text NOT NULL DEFAULT '',
  ADD CONSTRAINT physical_rooms_size_sqm_range
    CHECK (size_sqm IS NULL OR (size_sqm > 0 AND size_sqm <= 1000));

WITH ranked AS (
  SELECT
    c.id,
    lower(btrim(c.name ->> 'en')) AS kind,
    row_number() OVER (
      PARTITION BY lower(btrim(c.name ->> 'en'))
      ORDER BY
        (EXISTS (SELECT 1 FROM physical_rooms r WHERE r.category_id = c.id)
          OR EXISTS (SELECT 1 FROM rate_plans p WHERE p.category_id = c.id)
          OR EXISTS (SELECT 1 FROM reservations v WHERE v.category_id = c.id)) DESC,
        c.is_test ASC,
        c.sort_order,
        c.created_at,
        c.id
    ) AS canonical_rank
  FROM room_categories c
  WHERE lower(btrim(coalesce(c.name ->> 'en', ''))) IN ('single', 'double', 'triple')
    AND c.max_occupancy = CASE lower(btrim(c.name ->> 'en'))
      WHEN 'single' THEN 1
      WHEN 'double' THEN 2
      WHEN 'triple' THEN 3
    END
)
UPDATE room_categories c
SET archived = true,
    active = false,
    updated_at = now()
WHERE NOT EXISTS (
  SELECT 1 FROM ranked r WHERE r.id = c.id AND r.canonical_rank = 1
);

-- Seed any canonical category missing from an existing catalog. A brand-new
-- empty database is seeded by the listing seed instead, so test fixtures and
-- first-install imports do not collide with pre-created rows. Existing canonical
-- rows (including their photos, prices and deposit settings) are untouched.
INSERT INTO room_categories (id, name, description, max_occupancy, beds, sort_order)
SELECT
  CASE
    WHEN EXISTS (SELECT 1 FROM room_categories existing WHERE existing.id = seed.id)
      THEN seed.id || '-' || left(replace(gen_random_uuid()::text, '-', ''), 12)
    ELSE seed.id
  END,
  seed.name, '{}'::jsonb, seed.max_occupancy, '', seed.sort_order
FROM (VALUES
  ('listing-single', '{"en":"Single","ar":"مفردة","fr":"Simple","de":"Einzelzimmer","it":"Singola","es":"Individual","ru":"Одноместный"}'::jsonb, 1, 0),
  ('listing-double', '{"en":"Double","ar":"مزدوجة","fr":"Double","de":"Doppelzimmer","it":"Doppia","es":"Doble","ru":"Двухместный"}'::jsonb, 2, 1),
  ('listing-triple', '{"en":"Triple","ar":"ثلاثية","fr":"Triple","de":"Dreibettzimmer","it":"Tripla","es":"Triple","ru":"Трёхместный"}'::jsonb, 3, 2)
) AS seed(id, name, max_occupancy, sort_order)
WHERE EXISTS (SELECT 1 FROM room_categories)
  AND NOT EXISTS (
  SELECT 1 FROM room_categories c
  WHERE c.archived = false
    AND lower(btrim(coalesce(c.name ->> 'en', ''))) = lower(seed.name ->> 'en')
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE room_categories
  ADD CONSTRAINT room_categories_archived_inactive
    CHECK (archived = false OR active = false);

CREATE INDEX room_categories_canonical_idx
  ON room_categories (sort_order, id)
  WHERE archived = false;

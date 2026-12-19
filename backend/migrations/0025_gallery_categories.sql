-- 0025: professional gallery categories.
--
-- Gallery items used to carry a free-text `category` string chosen from a
-- hard-coded dashboard list. This migration promotes that string to a real
-- dashboard-managed table (localized name/description, slug, ordering,
-- active flag) and points every existing item at the category its legacy
-- string names, so no photograph changes group during the upgrade:
--
--   * The seven categories the dashboard always offered are seeded with
--     their existing localized labels and dashboard order, even when no
--     item uses them yet. Their slugs are unchanged, which keeps the
--     media slots (`hero`, `experience`, `about-story`) resolving to the
--     same items as before.
--   * Any other legacy string (including the old `property` default)
--     becomes a category of its own. Strings that slugify to the same
--     slug (case/punctuation variants) merge into one category; the
--     original label is kept as the name in every hand-written language
--     so the group never renders blank before an admin translates it.
--   * Empty legacy strings stay uncategorized (`category_id IS NULL`).
--
-- The legacy `gallery_items.category` column is kept and synchronized to
-- the assigned category's slug by the API (expand-and-contract): rolling
-- back to the previous release still shows the right groups, and a later
-- migration can drop the column once the new code is proven. Deleting a
-- category unassigns its items (ON DELETE SET NULL) and clears the legacy
-- slug first, so a deleted group can never resurrect through the string.

CREATE TABLE gallery_categories (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  slug text NOT NULL
    CHECK (char_length(slug) BETWEEN 1 AND 60)
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(name) = 'object'),
  description jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(description) = 'object'),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX gallery_categories_slug_unique ON gallery_categories (slug);
-- One English label per category: filter buttons must never be ambiguous.
-- Categories named only in other languages (empty English) may coexist.
CREATE UNIQUE INDEX gallery_categories_name_en_unique
  ON gallery_categories (lower(btrim(name ->> 'en')))
  WHERE btrim(coalesce(name ->> 'en', '')) <> '';
CREATE INDEX gallery_categories_active_order_idx
  ON gallery_categories (sort_order, id) WHERE active = true;

ALTER TABLE gallery_items
  ADD COLUMN category_id text REFERENCES gallery_categories(id) ON DELETE SET NULL;
CREATE INDEX gallery_items_category_order_idx
  ON gallery_items (category_id, sort_order, id);

-- The dashboard's historical category list, in its historical order, with
-- the labels the interface already showed for each slug.
INSERT INTO gallery_categories (slug, name, sort_order) VALUES
  ('hero', jsonb_build_object(
     'en', 'Main image', 'ar', 'الصورة الرئيسية', 'fr', 'Image principale',
     'de', 'Hauptbild', 'it', 'Immagine principale', 'es', 'Imagen principal',
     'ru', 'Главное изображение'), 10),
  ('experience', jsonb_build_object(
     'en', 'Experience', 'ar', 'التجربة', 'fr', 'Expérience',
     'de', 'Erlebnis', 'it', 'Esperienza', 'es', 'Experiencia',
     'ru', 'Впечатления'), 20),
  ('about-story', jsonb_build_object(
     'en', 'Hotel story', 'ar', 'قصة الفندق', 'fr', 'Histoire de l’hôtel',
     'de', 'Hotelgeschichte', 'it', 'Storia dell’hotel', 'es', 'Historia del hotel',
     'ru', 'История отеля'), 30),
  ('architecture', jsonb_build_object(
     'en', 'Architecture', 'ar', 'العمارة', 'fr', 'Architecture',
     'de', 'Architektur', 'it', 'Architettura', 'es', 'Arquitectura',
     'ru', 'Архитектура'), 40),
  ('rooms', jsonb_build_object(
     'en', 'Rooms', 'ar', 'الغرف', 'fr', 'Chambres',
     'de', 'Zimmer', 'it', 'Camere', 'es', 'Habitaciones',
     'ru', 'Номера'), 50),
  ('grounds', jsonb_build_object(
     'en', 'Grounds', 'ar', 'محيط الفندق', 'fr', 'Extérieurs',
     'de', 'Außenanlagen', 'it', 'Esterni', 'es', 'Exteriores',
     'ru', 'Территория'), 60),
  ('surroundings', jsonb_build_object(
     'en', 'Surroundings', 'ar', 'المنطقة المحيطة', 'fr', 'Environs',
     'de', 'Umgebung', 'it', 'Dintorni', 'es', 'Alrededores',
     'ru', 'Окрестности'), 70)
ON CONFLICT (slug) DO NOTHING;

-- Every remaining legacy string becomes a category. Slugification mirrors
-- the API/dashboard helper: lowercase, non-alphanumeric runs become one
-- hyphen, hyphens trimmed, capped at 60 characters. A string with no
-- slug-able characters at all (e.g. only punctuation or Arabic) gets a
-- deterministic hash slug so its items keep their group instead of
-- silently becoming uncategorized.
WITH legacy AS (
  SELECT
    btrim(category) AS label,
    CASE
      WHEN slug = '' THEN 'category-' || substr(md5(lower(btrim(category))), 1, 8)
      ELSE slug
    END AS slug
  FROM (
    SELECT
      category,
      btrim(
        left(
          btrim(regexp_replace(lower(btrim(category)), '[^a-z0-9]+', '-', 'g'), '-'),
          60
        ),
        '-'
      ) AS slug
    FROM gallery_items
    WHERE btrim(category) <> ''
  ) normalized
),
grouped AS (
  SELECT slug, min(label) AS label FROM legacy GROUP BY slug
),
-- A legacy label that already names a seeded category in English (for
-- example "Main image" for `hero`, or "The lodge" for `property`) must
-- not create a second category with the same English name; its items are
-- assigned to the existing category by name below instead.
deduped AS (
  SELECT DISTINCT ON (lower(CASE slug WHEN 'property' THEN 'The lodge' ELSE label END))
    slug, label
  FROM grouped
  ORDER BY lower(CASE slug WHEN 'property' THEN 'The lodge' ELSE label END), slug
)
INSERT INTO gallery_categories (slug, name, sort_order)
SELECT
  grouped.slug,
  CASE grouped.slug
    WHEN 'property' THEN jsonb_build_object(
      'en', 'The lodge', 'ar', 'الفندق', 'fr', 'L’écolodge',
      'de', 'Die Lodge', 'it', 'Il lodge', 'es', 'El alojamiento',
      'ru', 'Лодж')
    ELSE jsonb_build_object(
      'en', grouped.label, 'ar', grouped.label, 'fr', grouped.label,
      'de', grouped.label, 'it', grouped.label, 'es', grouped.label,
      'ru', grouped.label)
  END,
  CASE grouped.slug WHEN 'property' THEN 80 ELSE 100 END
    + row_number() OVER (ORDER BY grouped.slug)
FROM deduped grouped
WHERE NOT EXISTS (
  SELECT 1 FROM gallery_categories existing
  WHERE lower(btrim(existing.name ->> 'en'))
      = lower(btrim(CASE grouped.slug WHEN 'property' THEN 'The lodge' ELSE grouped.label END))
)
ON CONFLICT (slug) DO NOTHING;

-- Point every item at the category its legacy string names, then rewrite
-- the legacy string to the canonical slug so both representations agree.
WITH legacy AS (
  SELECT
    id,
    btrim(category) AS label,
    CASE
      WHEN slug = '' THEN 'category-' || substr(md5(lower(btrim(category))), 1, 8)
      ELSE slug
    END AS slug
  FROM (
    SELECT
      id,
      category,
      btrim(
        left(
          btrim(regexp_replace(lower(btrim(category)), '[^a-z0-9]+', '-', 'g'), '-'),
          60
        ),
        '-'
      ) AS slug
    FROM gallery_items
    WHERE btrim(category) <> ''
  ) normalized
)
UPDATE gallery_items item
SET category_id = category.id,
    category = category.slug
FROM legacy
JOIN LATERAL (
  SELECT candidate.id, candidate.slug
  FROM gallery_categories candidate
  WHERE candidate.slug = legacy.slug
     OR lower(btrim(candidate.name ->> 'en')) = lower(legacy.label)
     OR (legacy.slug = 'the-lodge' AND candidate.slug = 'property')
  ORDER BY (candidate.slug = legacy.slug) DESC, candidate.sort_order, candidate.id
  LIMIT 1
) category ON true
WHERE item.id = legacy.id;

-- Realtime invalidation: admins always hear about category changes (an
-- inactive category still exists in the dashboard), while anonymous
-- subscribers only hear about categories that are or just stopped being
-- public, mirroring the gallery_items visibility rule in 0005.
CREATE OR REPLACE FUNCTION emit_gallery_category_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  action_arg text;
  subject_arg text;
  public_visible boolean;
BEGIN
  action_arg := CASE TG_OP
    WHEN 'INSERT' THEN 'created'
    WHEN 'UPDATE' THEN 'updated'
    ELSE 'deleted'
  END;
  subject_arg := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  public_visible := (TG_OP <> 'DELETE' AND NEW.active)
                 OR (TG_OP <> 'INSERT' AND OLD.active);

  INSERT INTO domain_events (audience, resource, action, subject_id)
  VALUES ('admin', 'gallery_categories', action_arg, subject_arg);
  IF public_visible THEN
    INSERT INTO domain_events (audience, resource, action, subject_id)
    VALUES ('public', 'gallery_categories', action_arg, subject_arg);
  END IF;
  PERFORM pg_notify('siwa_domain_events', currval('domain_events_id_seq')::text);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER gallery_categories_events
  AFTER INSERT OR UPDATE OR DELETE ON gallery_categories
  FOR EACH ROW EXECUTE FUNCTION emit_gallery_category_event();

-- Deleting a category unassigns its items; clear the legacy slug in the
-- same statement so the string cannot resurrect the deleted group.
CREATE OR REPLACE FUNCTION clear_gallery_category_legacy() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE gallery_items SET category = '' WHERE category_id = OLD.id;
  RETURN OLD;
END;
$$;
CREATE TRIGGER gallery_categories_clear_legacy
  BEFORE DELETE ON gallery_categories
  FOR EACH ROW EXECUTE FUNCTION clear_gallery_category_legacy();

REVOKE ALL ON gallery_categories FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON gallery_categories TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON gallery_categories TO siwa_backup;
  END IF;
END $$;

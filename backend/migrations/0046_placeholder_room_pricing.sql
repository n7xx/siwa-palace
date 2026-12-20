-- Editable placeholder launch pricing requested by owner.
-- Only seeds a category that has no active, non-test, non-archived plan.
UPDATE room_categories
SET deposit_percent = 25, updated_at = now()
WHERE lower(btrim(coalesce(name->>'en',''))) IN ('single','double','triple')
  AND deleted_at IS NULL AND archived = false AND is_test = false
  AND coalesce(deposit_percent,0) = 0;

INSERT INTO rate_plans (
  category_id, name, nightly_rate_minor, pricing_mode, per_person_rate_minor,
  occupancy_rates, cancellation, payment, deposit_percent, min_nights,
  max_nights, seasonal_rates, active, archived, is_test
)
SELECT c.id,
  jsonb_build_object('en','Standard rate','ar','السعر الأساسي'),
  CASE lower(btrim(c.name->>'en')) WHEN 'single' THEN 1500 WHEN 'double' THEN 2000 ELSE 3000 END,
  'per_person',
  CASE lower(btrim(c.name->>'en')) WHEN 'single' THEN 1500 ELSE 1000 END,
  CASE lower(btrim(c.name->>'en'))
    WHEN 'single' THEN '{"1":1500}'::jsonb
    WHEN 'double' THEN '{"1":1500,"2":2000}'::jsonb
    ELSE '{"2":2000,"3":3000}'::jsonb END,
  'flexible','deposit',25,1,60,'[]'::jsonb,true,false,false
FROM room_categories c
WHERE lower(btrim(coalesce(c.name->>'en',''))) IN ('single','double','triple')
  AND c.deleted_at IS NULL AND c.archived = false AND c.is_test = false AND c.active = true
  AND NOT EXISTS (
    SELECT 1 FROM rate_plans p
    WHERE p.category_id = c.id AND p.active = true
      AND p.archived = false AND p.is_test = false
  );

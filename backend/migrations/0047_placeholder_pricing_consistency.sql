-- Corrective follow-up to 0046. Staging already had a 30% Triple deposit,
-- and 0046 only filled zero deposits, so the placeholder was inconsistent.
-- The owner-requested placeholder deposit is 25% for every fixed category.
UPDATE room_categories
SET deposit_percent = 25, updated_at = now()
WHERE lower(btrim(coalesce(name->>'en',''))) IN ('single','double','triple')
  AND deleted_at IS NULL AND archived = false AND is_test = false AND active = true;

UPDATE rate_plans p
SET deposit_percent = 25, updated_at = now()
FROM room_categories c
WHERE c.id = p.category_id
  AND lower(btrim(coalesce(c.name->>'en',''))) IN ('single','double','triple')
  AND c.deleted_at IS NULL AND c.archived = false AND c.is_test = false AND c.active = true
  AND p.active = true AND p.archived = false AND p.is_test = false
  AND p.payment = 'deposit'
  AND lower(btrim(coalesce(p.name->>'en',''))) = 'standard rate';

-- Seed per category row, including a duplicate canonical row that a card
-- projection might select, if that row still has no active public plan.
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

-- Occupancy rules and flexible pricing.
-- Single sells for 1 guest, Double for 1-2, Triple for 2-3 (never 1).
-- Rate plans keep the legacy room nightly price and gain an editable
-- per-person nightly price plus explicit nightly prices per occupancy.
ALTER TABLE room_categories
  ADD COLUMN min_occupancy integer NOT NULL DEFAULT 1
    CHECK (min_occupancy BETWEEN 1 AND 20);

UPDATE room_categories
SET min_occupancy = CASE
      WHEN lower(btrim(coalesce(name ->> 'en', ''))) = 'triple' AND max_occupancy = 3 THEN 2
      ELSE 1
    END,
    updated_at = now();

ALTER TABLE room_categories
  ADD CONSTRAINT room_categories_occupancy_range
    CHECK (min_occupancy <= max_occupancy);

ALTER TABLE rate_plans
  ADD COLUMN pricing_mode text NOT NULL DEFAULT 'room'
    CHECK (pricing_mode IN ('room', 'per_person')),
  ADD COLUMN per_person_rate_minor bigint NOT NULL DEFAULT 0
    CHECK (per_person_rate_minor >= 0),
  ADD COLUMN occupancy_rates jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(occupancy_rates) = 'object');

-- 0045: occupancy pricing on rate plans (owner decision).
--
-- The three fixed categories sell the whole room with a guest range:
-- Single exactly 1 guest, Double 1-2, Triple 2-3 (never 1). The range is
-- enforced in the booking service from max_occupancy; this migration only
-- adds the optional price inputs, all nullable/defaulted so every existing
-- plan keeps pricing exactly as before (base/seasonal nightly rate).
--
-- Pricing precedence per room, resolved server-side at quote time:
--   1. the occupancy price for that room's guest count, when set;
--   2. per-person pricing (per_person_rate_minor x guests) when enabled
--      and set;
--   3. the existing nightly rate (seasonal price when one covers the
--      night, else the base rate).
-- Occupancy/per-person prices are whole-room nightly USD minor units and
-- share the 100,000 USD/night cap with the base and seasonal rates.
ALTER TABLE rate_plans
  ADD COLUMN IF NOT EXISTS occupancy_1_rate_minor bigint,
  ADD COLUMN IF NOT EXISTS occupancy_2_rate_minor bigint,
  ADD COLUMN IF NOT EXISTS occupancy_3_rate_minor bigint,
  ADD COLUMN IF NOT EXISTS per_person_pricing_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS per_person_rate_minor bigint;

ALTER TABLE rate_plans
  DROP CONSTRAINT IF EXISTS rate_plans_occupancy_pricing_range;
ALTER TABLE rate_plans
  ADD CONSTRAINT rate_plans_occupancy_pricing_range CHECK (
    (occupancy_1_rate_minor IS NULL OR occupancy_1_rate_minor BETWEEN 1 AND 10000000)
    AND (occupancy_2_rate_minor IS NULL OR occupancy_2_rate_minor BETWEEN 1 AND 10000000)
    AND (occupancy_3_rate_minor IS NULL OR occupancy_3_rate_minor BETWEEN 1 AND 10000000)
    AND (per_person_rate_minor IS NULL OR per_person_rate_minor BETWEEN 1 AND 10000000)
    -- Per-person mode can only be switched on with a price to multiply;
    -- a stored price with the mode off is kept for later re-enabling.
    AND (per_person_pricing_enabled = false OR per_person_rate_minor IS NOT NULL)
  );

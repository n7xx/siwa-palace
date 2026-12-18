-- Room-level deposit percentage. Existing deposit rate plans keep working:
-- when a room percentage is set (> 0) it is authoritative for deposit plans;
-- otherwise the legacy rate-plan percentage remains the fallback.
ALTER TABLE room_categories
  ADD COLUMN IF NOT EXISTS deposit_percent numeric NOT NULL DEFAULT 0;

ALTER TABLE room_categories
  DROP CONSTRAINT IF EXISTS room_categories_deposit_percent_range;
ALTER TABLE room_categories
  ADD CONSTRAINT room_categories_deposit_percent_range
  CHECK (deposit_percent >= 0 AND deposit_percent <= 100);

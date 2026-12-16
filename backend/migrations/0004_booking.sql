-- 0004: server-side booking creation, pricing, availability, holds, and
-- guest cancellation. Ported behavior from the previous schema's
-- create_public_reservation / guest_cancel_reservation / assert_available
-- functions and the frontend pricing engine, with two deliberate changes:
--   * holds are persistent rows (previously only a local frontend concept
--     plus booking_settings.hold_minutes; the old server never stored them);
--   * idempotency keys carry a request fingerprint so a reused
--     client_request_id with a different payload is a conflict instead of
--     silently returning somebody else's reservation reference.
-- Authorization stays in the backend API (default deny); no RLS, no RPCs.

-- Booking settings columns present in the original schema but missed in 0002.
ALTER TABLE booking_settings
  ADD COLUMN check_in_time text NOT NULL DEFAULT '14:00'
    CHECK (check_in_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  ADD COLUMN check_out_time text NOT NULL DEFAULT '12:00'
    CHECK (check_out_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- SHA-256 of the normalized creation payload (captcha token excluded).
-- NULL for reservations created before this migration.
ALTER TABLE reservations
  ADD COLUMN request_fingerprint text
    CHECK (request_fingerprint IS NULL OR request_fingerprint ~ '^[0-9a-f]{64}$');

CREATE TABLE inventory_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id text NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  rate_plan_id text NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  nights integer NOT NULL CHECK (nights BETWEEN 1 AND 60),
  rooms integer NOT NULL CHECK (rooms BETWEEN 1 AND 10),
  adults integer NOT NULL CHECK (adults BETWEEN 1 AND 60),
  children integer NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 60),
  guest_email text NOT NULL
    CHECK (char_length(guest_email) BETWEEN 3 AND 254 AND guest_email = lower(guest_email)),
  guest_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'consumed', 'released', 'expired')),
  -- Only the SHA-256 of the hold token is stored. The raw token is derived
  -- deterministically (HMAC over the idempotency key + fingerprint) so an
  -- idempotent replay can return it again without persisting it.
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  client_request_id uuid NOT NULL UNIQUE,
  request_fingerprint text NOT NULL CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  -- Price and rate-plan terms frozen at hold creation; conversion honors
  -- them for the (short) hold lifetime.
  price jsonb NOT NULL,
  rate_plan_snapshot jsonb NOT NULL,
  reservation_id text REFERENCES reservations(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in),
  CHECK (nights = check_out - check_in),
  CHECK ((status = 'consumed') = (reservation_id IS NOT NULL))
);
CREATE INDEX inventory_holds_category_dates_idx
  ON inventory_holds(category_id, check_in, check_out)
  WHERE status = 'active';
CREATE INDEX inventory_holds_expires_idx
  ON inventory_holds(expires_at) WHERE status = 'active';

-- Rate-plan invariants from the original schema, missed in 0002. NOT VALID
-- so pre-existing staging rows cannot block the migration; the checks are
-- still enforced on every insert/update. Validate after data cleanup with
-- ALTER TABLE rate_plans VALIDATE CONSTRAINT <name>.
ALTER TABLE rate_plans
  ADD CONSTRAINT rate_plans_active_rate_positive
    CHECK (NOT active OR nightly_rate_minor > 0) NOT VALID,
  ADD CONSTRAINT rate_plans_deposit_percent_positive
    CHECK (payment <> 'deposit' OR deposit_percent > 0) NOT VALID;

-- Seasonal-rate validation ported from the original validate_rate_plan
-- trigger: at most 50 non-overlapping [start, end) seasons, positive rates.
CREATE OR REPLACE FUNCTION validate_rate_plan_seasons() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE s jsonb; t jsonb; i integer; j integer; n integer;
BEGIN
  IF jsonb_typeof(NEW.seasonal_rates) <> 'array' THEN
    RAISE EXCEPTION 'invalid_seasons';
  END IF;
  n := jsonb_array_length(NEW.seasonal_rates);
  IF n > 50 THEN RAISE EXCEPTION 'invalid_seasons'; END IF;
  FOR i IN 0..n - 1 LOOP
    s := NEW.seasonal_rates->i;
    IF (s->>'start') IS NULL OR (s->>'end') IS NULL
       OR (s->>'end')::date <= (s->>'start')::date
       OR COALESCE((s->>'nightlyRateMinor')::bigint, 0) <= 0 THEN
      RAISE EXCEPTION 'invalid_seasons';
    END IF;
    FOR j IN i + 1..n - 1 LOOP
      t := NEW.seasonal_rates->j;
      IF (s->>'start')::date < (t->>'end')::date
         AND (t->>'start')::date < (s->>'end')::date THEN
        RAISE EXCEPTION 'overlapping_seasons';
      END IF;
    END LOOP;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER rate_plans_validate_seasons
  BEFORE INSERT OR UPDATE ON rate_plans
  FOR EACH ROW EXECUTE FUNCTION validate_rate_plan_seasons();

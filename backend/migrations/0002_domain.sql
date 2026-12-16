-- 0002: domain tables ported from the existing application schema.
-- Changes vs the old schema: user references are text ids into "user" (Better
-- Auth) instead of uuid into auth.users; RLS policies, GRANTs to
-- anon/authenticated/service_role, and SECURITY DEFINER RPCs are NOT ported.
-- Authorization, pricing, availability, and state transitions move into the
-- backend API layer (default deny, U07). Constraints and checks are kept.

CREATE TABLE room_categories (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name jsonb NOT NULL DEFAULT '{}'::jsonb,
  description jsonb NOT NULL DEFAULT '{}'::jsonb,
  max_occupancy integer NOT NULL DEFAULT 2 CHECK (max_occupancy BETWEEN 1 AND 20),
  beds text NOT NULL DEFAULT '' CHECK (char_length(beds) <= 200),
  amenities text[] NOT NULL DEFAULT '{}',
  photos text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE physical_rooms (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category_id text NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
  status text NOT NULL DEFAULT 'in_service'
    CHECK (status IN ('in_service', 'maintenance', 'out_of_service')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX physical_rooms_category_idx ON physical_rooms(category_id);

CREATE TABLE rate_plans (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category_id text NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  name jsonb NOT NULL DEFAULT '{}'::jsonb,
  nightly_rate_minor bigint NOT NULL DEFAULT 0 CHECK (nightly_rate_minor >= 0),
  cancellation text NOT NULL DEFAULT 'flexible' CHECK (cancellation IN ('flexible', 'non_refundable')),
  payment text NOT NULL DEFAULT 'pay_at_property' CHECK (payment IN ('pay_at_property', 'deposit', 'full_prepay')),
  deposit_percent numeric NOT NULL DEFAULT 0 CHECK (deposit_percent >= 0 AND deposit_percent <= 100),
  min_nights integer NOT NULL DEFAULT 1 CHECK (min_nights BETWEEN 1 AND 60),
  max_nights integer NOT NULL DEFAULT 60 CHECK (max_nights BETWEEN 1 AND 60),
  seasonal_rates jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_nights >= min_nights)
);
CREATE INDEX rate_plans_category_idx ON rate_plans(category_id);

CREATE TABLE inventory_blocks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  room_id text NOT NULL REFERENCES physical_rooms(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
CREATE INDEX inventory_blocks_room_dates_idx ON inventory_blocks(room_id, start_date, end_date);

CREATE TABLE booking_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  tax_percent numeric NOT NULL DEFAULT 14 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  service_fee_minor bigint NOT NULL DEFAULT 0 CHECK (service_fee_minor >= 0),
  hold_minutes integer NOT NULL DEFAULT 30 CHECK (hold_minutes BETWEEN 1 AND 1440),
  contact_email text NOT NULL DEFAULT '' CHECK (char_length(contact_email) <= 254),
  contact_phone text NOT NULL DEFAULT '' CHECK (char_length(contact_phone) <= 40),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO booking_settings (id) VALUES (true);

CREATE TABLE reservations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference text NOT NULL UNIQUE CHECK (reference ~ '^SP-[A-Z0-9]{6}$'),
  category_id text NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  room_id text REFERENCES physical_rooms(id) ON DELETE SET NULL,
  rate_plan_id text NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  nights integer NOT NULL CHECK (nights BETWEEN 1 AND 60),
  rooms integer NOT NULL CHECK (rooms BETWEEN 1 AND 10),
  adults integer NOT NULL CHECK (adults BETWEEN 1 AND 60),
  children integer NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 60),
  guest_name text NOT NULL CHECK (char_length(guest_name) BETWEEN 1 AND 120),
  guest_email text NOT NULL CHECK (char_length(guest_email) BETWEEN 3 AND 254 AND guest_email = lower(guest_email)),
  guest_phone text NOT NULL DEFAULT '' CHECK (char_length(guest_phone) <= 30),
  guest_country text NOT NULL DEFAULT '' CHECK (char_length(guest_country) <= 80),
  guest_arrival_time text NOT NULL DEFAULT '' CHECK (char_length(guest_arrival_time) <= 5),
  guest_requests text NOT NULL DEFAULT '' CHECK (char_length(guest_requests) <= 1000),
  guest_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','awaiting_payment','confirmed','cancelled','expired','payment_failed','refund_pending','refunded')),
  price jsonb NOT NULL,
  rate_plan_snapshot jsonb NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  assigned_to text REFERENCES "user"(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'website' CHECK (source IN ('website', 'staff')),
  client_request_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in),
  CHECK (nights = check_out - check_in),
  CONSTRAINT reservations_no_double_room EXCLUDE USING gist
    (room_id WITH =, daterange(check_in, check_out) WITH &&)
    WHERE (room_id IS NOT NULL AND status IN ('pending', 'awaiting_payment', 'confirmed'))
);
CREATE INDEX reservations_category_dates_idx ON reservations(category_id, check_in, check_out);
CREATE INDEX reservations_guest_user_idx ON reservations(guest_user_id);
CREATE INDEX reservations_email_idx ON reservations(guest_email);
CREATE INDEX reservations_status_idx ON reservations(status, check_in);

CREATE TABLE payments (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reservation_id text NOT NULL REFERENCES reservations(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('payment', 'refund')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency IN ('EGP', 'USD', 'EUR', 'GBP')),
  status text NOT NULL CHECK (status IN ('succeeded', 'pending', 'failed', 'refund_pending', 'refund_completed')),
  method text NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'card_terminal', 'bank_transfer', 'online_gateway', 'other')),
  base_amount_minor bigint NOT NULL CHECK (base_amount_minor > 0),
  exchange_rate numeric NOT NULL CHECK (exchange_rate > 0),
  original_payment_id text REFERENCES payments(id) ON DELETE RESTRICT,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  external_reference text,
  recorded_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'payment' AND status IN ('succeeded', 'pending', 'failed') AND original_payment_id IS NULL)
    OR (kind = 'refund' AND status IN ('refund_pending', 'refund_completed') AND original_payment_id IS NOT NULL)
  )
);
CREATE INDEX payments_reservation_idx ON payments(reservation_id, created_at);

CREATE TABLE site_content (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  key text NOT NULL UNIQUE CHECK (char_length(key) BETWEEN 1 AND 120),
  title jsonb NOT NULL DEFAULT '{}'::jsonb,
  body jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'needs_verification', 'approved', 'published')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE faqs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  question jsonb NOT NULL DEFAULT '{}'::jsonb,
  answer jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'needs_verification', 'approved', 'published')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gallery_items (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  url text NOT NULL CHECK (char_length(url) BETWEEN 1 AND 2048),
  type text NOT NULL DEFAULT 'image' CHECK (type IN ('image', 'video')),
  category text NOT NULL DEFAULT 'property' CHECK (char_length(category) <= 60),
  caption jsonb NOT NULL DEFAULT '{}'::jsonb,
  alt text NOT NULL DEFAULT '' CHECK (char_length(alt) <= 300),
  visible boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  is_placeholder boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE site_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  display_rates jsonb NOT NULL DEFAULT '{"EGP":1}'::jsonb,
  deposit_percent numeric NOT NULL DEFAULT 0 CHECK (deposit_percent >= 0 AND deposit_percent <= 100),
  children_enabled boolean NOT NULL DEFAULT true,
  max_occupancy_per_room integer NOT NULL DEFAULT 3 CHECK (max_occupancy_per_room BETWEEN 1 AND 20),
  contact_address text NOT NULL DEFAULT '' CHECK (char_length(contact_address) <= 300),
  contact_map_url text NOT NULL DEFAULT '' CHECK (char_length(contact_map_url) <= 2048),
  cancellation_policy jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO site_settings (id) VALUES (true);

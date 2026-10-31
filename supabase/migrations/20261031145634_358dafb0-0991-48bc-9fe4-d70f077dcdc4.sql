CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- ===== Roles =====
CREATE TYPE public.app_role AS ENUM ('admin', 'staff');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  granted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT, INSERT, DELETE ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin')
$$;
CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('admin', 'staff'))
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated, service_role;

CREATE POLICY "Users read own roles, admins read all" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins grant roles" ON public.user_roles FOR INSERT TO authenticated
  WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins revoke roles" ON public.user_roles FOR DELETE TO authenticated
  USING (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.guard_user_roles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.granted_by := COALESCE(auth.uid(), NEW.granted_by);
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF OLD.role = 'admin' AND (SELECT count(*) FROM public.user_roles WHERE role = 'admin') <= 1 THEN
    RAISE EXCEPTION 'last_admin' USING HINT = 'At least one admin must remain.';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_user_roles() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER user_roles_guard_insert BEFORE INSERT ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.guard_user_roles();
CREATE TRIGGER user_roles_guard_delete BEFORE DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.guard_user_roles();

-- ===== Shared timestamp trigger =====
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;
REVOKE EXECUTE ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon, authenticated;

-- ===== Guest profiles =====
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 254),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  country text NOT NULL DEFAULT '' CHECK (char_length(country) <= 80),
  avatar_url text NOT NULL DEFAULT '' CHECK (char_length(avatar_url) <= 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, country, avatar_url) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Guests read own profile, staff read all" ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Guests update own profile" ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id) WITH CHECK ((SELECT auth.uid()) = id);
CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ===== Staff invitations =====
CREATE TABLE public.staff_invitations (
  email text PRIMARY KEY CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  role public.app_role NOT NULL,
  invited_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz
);
GRANT SELECT, INSERT, DELETE ON public.staff_invitations TO authenticated;
GRANT ALL ON public.staff_invitations TO service_role;
ALTER TABLE public.staff_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read invitations" ON public.staff_invitations FOR SELECT TO authenticated USING (public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins create invitations" ON public.staff_invitations FOR INSERT TO authenticated WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins delete invitations" ON public.staff_invitations FOR DELETE TO authenticated USING (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.apply_staff_invitation(_user_id uuid, _email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv record;
BEGIN
  FOR inv IN SELECT * FROM public.staff_invitations WHERE email = lower(_email) LOOP
    INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (_user_id, inv.role, inv.invited_by)
      ON CONFLICT (user_id, role) DO NOTHING;
    UPDATE public.staff_invitations SET accepted_at = now() WHERE email = inv.email;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.apply_staff_invitation(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.handle_auth_user_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.profiles (id, email, full_name, avatar_url)
    VALUES (NEW.id, lower(COALESCE(NEW.email, '')),
      left(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''), 120),
      left(COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', ''), 2048))
    ON CONFLICT (id) DO NOTHING;
  ELSIF NEW.email IS DISTINCT FROM OLD.email THEN
    UPDATE public.profiles SET email = lower(COALESCE(NEW.email, '')) WHERE id = NEW.id;
  END IF;
  -- Roles follow verified email ownership only.
  IF NEW.email_confirmed_at IS NOT NULL AND NEW.email IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.email_confirmed_at IS NULL OR NEW.email IS DISTINCT FROM OLD.email) THEN
    PERFORM public.apply_staff_invitation(NEW.id, NEW.email);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_auth_user_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_change();
CREATE TRIGGER on_auth_user_updated AFTER UPDATE OF email, email_confirmed_at ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_change();

CREATE OR REPLACE FUNCTION public.handle_new_invitation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u record;
BEGIN
  NEW.invited_by := COALESCE(auth.uid(), NEW.invited_by);
  NEW.created_at := now();
  NEW.accepted_at := NULL;
  SELECT id, email INTO u FROM auth.users WHERE lower(email) = NEW.email AND email_confirmed_at IS NOT NULL LIMIT 1;
  IF FOUND THEN
    INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (u.id, NEW.role, NEW.invited_by)
      ON CONFLICT (user_id, role) DO NOTHING;
    NEW.accepted_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_invitation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER staff_invitation_created BEFORE INSERT ON public.staff_invitations FOR EACH ROW EXECUTE FUNCTION public.handle_new_invitation();

-- ===== Rooms, rates, inventory =====
CREATE TABLE public.room_categories (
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
GRANT SELECT ON public.room_categories TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.room_categories TO authenticated;
GRANT ALL ON public.room_categories TO service_role;
ALTER TABLE public.room_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads active room types" ON public.room_categories FOR SELECT TO anon, authenticated
  USING (active OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins manage room types" ON public.room_categories FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER room_categories_touch BEFORE UPDATE ON public.room_categories FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.physical_rooms (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category_id text NOT NULL REFERENCES public.room_categories(id) ON DELETE RESTRICT,
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX physical_rooms_category_idx ON public.physical_rooms(category_id);
GRANT SELECT ON public.physical_rooms TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.physical_rooms TO authenticated;
GRANT ALL ON public.physical_rooms TO service_role;
ALTER TABLE public.physical_rooms ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads active rooms" ON public.physical_rooms FOR SELECT TO anon, authenticated
  USING (active OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins manage rooms" ON public.physical_rooms FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER physical_rooms_touch BEFORE UPDATE ON public.physical_rooms FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.rate_plans (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category_id text NOT NULL REFERENCES public.room_categories(id) ON DELETE RESTRICT,
  name jsonb NOT NULL DEFAULT '{}'::jsonb,
  nightly_rate_minor bigint NOT NULL DEFAULT 0 CHECK (nightly_rate_minor >= 0),
  cancellation text NOT NULL DEFAULT 'flexible' CHECK (cancellation IN ('flexible', 'non_refundable')),
  payment text NOT NULL DEFAULT 'pay_at_property' CHECK (payment IN ('pay_at_property', 'deposit', 'full_prepay')),
  deposit_percent numeric NOT NULL DEFAULT 0 CHECK (deposit_percent >= 0 AND deposit_percent <= 100),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT active OR nightly_rate_minor > 0),
  CHECK (payment <> 'deposit' OR deposit_percent > 0)
);
CREATE INDEX rate_plans_category_idx ON public.rate_plans(category_id);
GRANT SELECT ON public.rate_plans TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rate_plans TO authenticated;
GRANT ALL ON public.rate_plans TO service_role;
ALTER TABLE public.rate_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads active rates" ON public.rate_plans FOR SELECT TO anon, authenticated
  USING (active OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins manage rates" ON public.rate_plans FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER rate_plans_touch BEFORE UPDATE ON public.rate_plans FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.inventory_blocks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  room_id text NOT NULL REFERENCES public.physical_rooms(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_blocks TO authenticated;
GRANT ALL ON public.inventory_blocks TO service_role;
ALTER TABLE public.inventory_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff manage blocks" ON public.inventory_blocks FOR ALL TO authenticated
  USING (public.is_staff((SELECT auth.uid()))) WITH CHECK (public.is_staff((SELECT auth.uid())));

CREATE TABLE public.booking_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  tax_percent numeric NOT NULL DEFAULT 14 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  service_fee_minor bigint NOT NULL DEFAULT 0 CHECK (service_fee_minor >= 0),
  hold_minutes integer NOT NULL DEFAULT 30 CHECK (hold_minutes BETWEEN 1 AND 1440),
  check_in_time text NOT NULL DEFAULT '14:00',
  check_out_time text NOT NULL DEFAULT '12:00',
  contact_email text NOT NULL DEFAULT '' CHECK (char_length(contact_email) <= 254),
  contact_phone text NOT NULL DEFAULT '' CHECK (char_length(contact_phone) <= 40),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.booking_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.booking_settings TO authenticated;
GRANT ALL ON public.booking_settings TO service_role;
ALTER TABLE public.booking_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads booking settings" ON public.booking_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins insert booking settings" ON public.booking_settings FOR INSERT TO authenticated WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins update booking settings" ON public.booking_settings FOR UPDATE TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER booking_settings_touch BEFORE UPDATE ON public.booking_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ===== Reservations =====
CREATE OR REPLACE FUNCTION public.reservation_transition_allowed(_from text, _to text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT _from = _to OR (_from, _to) IN (
    ('pending','awaiting_payment'), ('pending','confirmed'), ('pending','cancelled'), ('pending','expired'),
    ('awaiting_payment','confirmed'), ('awaiting_payment','payment_failed'), ('awaiting_payment','cancelled'), ('awaiting_payment','expired'),
    ('payment_failed','awaiting_payment'), ('payment_failed','cancelled'), ('payment_failed','expired'),
    ('confirmed','cancelled'), ('confirmed','refund_pending'),
    ('refund_pending','refunded'))
$$;

CREATE TABLE public.reservations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference text NOT NULL UNIQUE CHECK (reference ~ '^SP-[A-Z0-9]{6}$'),
  category_id text NOT NULL REFERENCES public.room_categories(id) ON DELETE RESTRICT,
  room_id text REFERENCES public.physical_rooms(id) ON DELETE SET NULL,
  rate_plan_id text NOT NULL REFERENCES public.rate_plans(id) ON DELETE RESTRICT,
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
  guest_user_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','awaiting_payment','confirmed','cancelled','expired','payment_failed','refund_pending','refunded')),
  price jsonb NOT NULL,
  rate_plan_snapshot jsonb NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  assigned_to uuid,
  source text NOT NULL DEFAULT 'website' CHECK (source IN ('website', 'staff')),
  client_request_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in),
  CONSTRAINT reservations_no_double_room EXCLUDE USING gist (room_id WITH =, daterange(check_in, check_out) WITH &&)
    WHERE (room_id IS NOT NULL AND status IN ('pending', 'awaiting_payment', 'confirmed'))
);
CREATE INDEX reservations_category_dates_idx ON public.reservations(category_id, check_in, check_out);
CREATE INDEX reservations_guest_user_idx ON public.reservations(guest_user_id);
CREATE INDEX reservations_email_idx ON public.reservations(guest_email);
GRANT SELECT, UPDATE ON public.reservations TO authenticated;
GRANT ALL ON public.reservations TO service_role;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read reservations" ON public.reservations FOR SELECT TO authenticated USING (public.is_staff((SELECT auth.uid())));
CREATE POLICY "Staff update reservations" ON public.reservations FOR UPDATE TO authenticated
  USING (public.is_staff((SELECT auth.uid()))) WITH CHECK (public.is_staff((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.guard_reservation_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    -- Frozen at creation; only trusted server code may reschedule or re-price.
    NEW.reference := OLD.reference; NEW.price := OLD.price; NEW.rate_plan_snapshot := OLD.rate_plan_snapshot;
    NEW.category_id := OLD.category_id; NEW.rate_plan_id := OLD.rate_plan_id;
    NEW.check_in := OLD.check_in; NEW.check_out := OLD.check_out; NEW.nights := OLD.nights; NEW.rooms := OLD.rooms;
    NEW.guest_user_id := OLD.guest_user_id; NEW.client_request_id := OLD.client_request_id;
    NEW.source := OLD.source; NEW.created_at := OLD.created_at;
  END IF;
  IF NOT public.reservation_transition_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'invalid_status_transition' USING DETAIL = OLD.status || ' -> ' || NEW.status;
  END IF;
  IF NEW.room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.physical_rooms WHERE id = NEW.room_id AND category_id = NEW.category_id) THEN
    RAISE EXCEPTION 'room_category_mismatch';
  END IF;
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NOT public.is_staff(NEW.assigned_to) THEN
    RAISE EXCEPTION 'assignee_not_staff';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_reservation_update() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reservations_guard BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.guard_reservation_update();

-- ===== Payments =====
CREATE TABLE public.payments (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reservation_id text NOT NULL REFERENCES public.reservations(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('payment', 'refund')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency IN ('EGP', 'USD', 'EUR', 'GBP')),
  status text NOT NULL CHECK (status IN ('succeeded', 'pending', 'failed', 'refund_pending', 'refund_completed')),
  method text NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'card_terminal', 'bank_transfer', 'online_gateway', 'other')),
  base_amount_minor bigint NOT NULL CHECK (base_amount_minor > 0),
  exchange_rate numeric NOT NULL CHECK (exchange_rate > 0),
  original_payment_id text REFERENCES public.payments(id) ON DELETE RESTRICT,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  external_reference text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'payment' AND status IN ('succeeded', 'pending', 'failed') AND original_payment_id IS NULL)
      OR (kind = 'refund' AND status IN ('refund_pending', 'refund_completed') AND original_payment_id IS NOT NULL))
);
CREATE UNIQUE INDEX payments_external_reference_idx ON public.payments(external_reference) WHERE external_reference IS NOT NULL;
CREATE INDEX payments_reservation_idx ON public.payments(reservation_id);
GRANT SELECT, INSERT, UPDATE ON public.payments TO authenticated;
GRANT ALL ON public.payments TO service_role;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read payments" ON public.payments FOR SELECT TO authenticated USING (public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins record payments" ON public.payments FOR INSERT TO authenticated WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins settle payments" ON public.payments FOR UPDATE TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.guard_payment()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE orig record; already bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
      NEW.recorded_by := auth.uid();
      NEW.created_at := now();
      IF NEW.method = 'online_gateway' THEN
        RAISE EXCEPTION 'gateway_only' USING HINT = 'Online payments are recorded only by the verified payment provider callback.';
      END IF;
      NEW.external_reference := NULL;
    END IF;
    IF NEW.kind = 'refund' THEN
      SELECT * INTO orig FROM public.payments WHERE id = NEW.original_payment_id FOR UPDATE;
      IF NOT FOUND OR orig.kind <> 'payment' OR orig.status <> 'succeeded' OR orig.reservation_id <> NEW.reservation_id OR orig.currency <> NEW.currency THEN
        RAISE EXCEPTION 'invalid_refund_source';
      END IF;
      SELECT COALESCE(sum(amount_minor), 0) INTO already FROM public.payments WHERE original_payment_id = orig.id;
      IF already + NEW.amount_minor > orig.amount_minor THEN
        RAISE EXCEPTION 'refund_exceeds_payment';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- Updates may only settle a pending movement.
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF NEW.reservation_id <> OLD.reservation_id OR NEW.kind <> OLD.kind OR NEW.amount_minor <> OLD.amount_minor
       OR NEW.currency <> OLD.currency OR NEW.method <> OLD.method OR NEW.base_amount_minor <> OLD.base_amount_minor
       OR NEW.exchange_rate <> OLD.exchange_rate OR NEW.original_payment_id IS DISTINCT FROM OLD.original_payment_id
       OR NEW.external_reference IS DISTINCT FROM OLD.external_reference OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
       OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'payment_immutable';
    END IF;
    IF OLD.method = 'online_gateway' AND NEW.status <> OLD.status THEN
      RAISE EXCEPTION 'gateway_only';
    END IF;
  END IF;
  IF NEW.status <> OLD.status AND NOT ((OLD.status = 'pending' AND NEW.status IN ('succeeded', 'failed'))
      OR (OLD.status = 'refund_pending' AND NEW.status = 'refund_completed')) THEN
    RAISE EXCEPTION 'invalid_payment_transition';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_payment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER payments_guard BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.guard_payment();

-- ===== Audit history =====
CREATE TABLE public.audit_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  at timestamptz NOT NULL DEFAULT now(),
  action text NOT NULL,
  detail text NOT NULL DEFAULT '',
  reservation_id text REFERENCES public.reservations(id) ON DELETE SET NULL,
  actor uuid
);
CREATE INDEX audit_events_at_idx ON public.audit_events(at DESC);
CREATE INDEX audit_events_reservation_idx ON public.audit_events(reservation_id);
GRANT SELECT ON public.audit_events TO authenticated;
GRANT ALL ON public.audit_events TO service_role;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read history" ON public.audit_events FOR SELECT TO authenticated USING (public.is_staff((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.log_reservation_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('reservation_created', NEW.reference, NEW.id, auth.uid());
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('status_' || NEW.status, NEW.reference, NEW.id, auth.uid());
  END IF;
  IF NEW.room_id IS DISTINCT FROM OLD.room_id THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('room_assigned', NEW.reference, NEW.id, auth.uid());
  END IF;
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('staff_assigned', NEW.reference, NEW.id, auth.uid());
  END IF;
  IF NEW.notes IS DISTINCT FROM OLD.notes THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('notes_updated', NEW.reference, NEW.id, auth.uid());
  END IF;
  IF NEW.check_in IS DISTINCT FROM OLD.check_in OR NEW.check_out IS DISTINCT FROM OLD.check_out THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('rescheduled', NEW.reference, NEW.id, auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_reservation_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reservations_audit AFTER INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.log_reservation_change();

CREATE OR REPLACE FUNCTION public.log_payment_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ref text;
BEGIN
  SELECT reference INTO ref FROM public.reservations WHERE id = NEW.reservation_id;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES (NEW.kind || '_' || NEW.status, ref, NEW.reservation_id, auth.uid());
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES (NEW.kind || '_' || NEW.status, ref, NEW.reservation_id, auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_payment_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER payments_audit AFTER INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.log_payment_change();

-- ===== Website content =====
CREATE TABLE public.site_content (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  key text NOT NULL UNIQUE CHECK (char_length(key) BETWEEN 1 AND 120),
  title jsonb NOT NULL DEFAULT '{}'::jsonb,
  body jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'needs_verification', 'approved', 'published')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.site_content TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_content TO authenticated;
GRANT ALL ON public.site_content TO service_role;
ALTER TABLE public.site_content ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads published content" ON public.site_content FOR SELECT TO anon, authenticated
  USING (status = 'published' OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins manage content" ON public.site_content FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER site_content_touch BEFORE UPDATE ON public.site_content FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.faqs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  question jsonb NOT NULL DEFAULT '{}'::jsonb,
  answer jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'needs_verification', 'approved', 'published')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.faqs TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.faqs TO authenticated;
GRANT ALL ON public.faqs TO service_role;
ALTER TABLE public.faqs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads published FAQs" ON public.faqs FOR SELECT TO anon, authenticated
  USING (status = 'published' OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins manage FAQs" ON public.faqs FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER faqs_touch BEFORE UPDATE ON public.faqs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.gallery_items (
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
GRANT SELECT ON public.gallery_items TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gallery_items TO authenticated;
GRANT ALL ON public.gallery_items TO service_role;
ALTER TABLE public.gallery_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads visible photos" ON public.gallery_items FOR SELECT TO anon, authenticated
  USING (visible OR public.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins manage photos" ON public.gallery_items FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER gallery_items_touch BEFORE UPDATE ON public.gallery_items FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.site_settings (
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
GRANT SELECT ON public.site_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.site_settings TO authenticated;
GRANT ALL ON public.site_settings TO service_role;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads site settings" ON public.site_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins insert site settings" ON public.site_settings FOR INSERT TO authenticated WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins update site settings" ON public.site_settings FOR UPDATE TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE TRIGGER site_settings_touch BEFORE UPDATE ON public.site_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ===== Anti-spam counters (server only) =====
CREATE TABLE public.request_rate_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);
GRANT ALL ON public.request_rate_limits TO service_role;
ALTER TABLE public.request_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w timestamptz; n integer;
BEGIN
  w := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  INSERT INTO public.request_rate_limits (bucket, window_start, hits) VALUES (p_bucket, w, 1)
    ON CONFLICT (bucket, window_start) DO UPDATE SET hits = public.request_rate_limits.hits + 1
    RETURNING hits INTO n;
  DELETE FROM public.request_rate_limits WHERE window_start < now() - interval '2 days';
  RETURN n <= p_limit;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer) TO service_role;

-- ===== Public availability (counts only, never guest data) =====
CREATE OR REPLACE FUNCTION public.public_occupancy()
RETURNS TABLE (category_id text, room_id text, check_in date, check_out date, rooms integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.category_id, r.room_id, r.check_in, r.check_out, r.rooms FROM public.reservations r
  WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed') AND r.check_out >= current_date
$$;
CREATE OR REPLACE FUNCTION public.public_inventory_blocks()
RETURNS TABLE (id text, room_id text, start_date date, end_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.room_id, b.start_date, b.end_date FROM public.inventory_blocks b
  JOIN public.physical_rooms p ON p.id = b.room_id AND p.active
  WHERE b.end_date >= current_date
$$;
GRANT EXECUTE ON FUNCTION public.public_occupancy() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.public_inventory_blocks() TO anon, authenticated, service_role;

-- ===== Server-only booking operations =====
CREATE OR REPLACE FUNCTION public.create_public_reservation(p jsonb)
RETURNS TABLE (out_reference text, out_created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing text; v_cat record; v_plan record;
  v_in date := (p->>'check_in')::date; v_out date := (p->>'check_out')::date;
  v_rooms integer := (p->>'rooms')::integer; v_total integer; v_night date; v_used integer; v_blocked integer;
  v_ref text; v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i integer;
BEGIN
  SELECT r.reference INTO v_existing FROM public.reservations r WHERE r.client_request_id = (p->>'client_request_id')::uuid;
  IF v_existing IS NOT NULL THEN RETURN QUERY SELECT v_existing, false; RETURN; END IF;
  SELECT * INTO v_cat FROM public.room_categories WHERE id = p->>'category_id' AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'category_unavailable'; END IF;
  SELECT * INTO v_plan FROM public.rate_plans WHERE id = p->>'rate_plan_id' AND category_id = v_cat.id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'rate_unavailable'; END IF;
  IF v_in < current_date OR v_out <= v_in OR v_out - v_in > 60 THEN RAISE EXCEPTION 'invalid_dates'; END IF;
  IF v_rooms < 1 OR v_rooms > 10 THEN RAISE EXCEPTION 'invalid_rooms'; END IF;
  IF (p->>'adults')::integer < 1 OR (p->>'adults')::integer + (p->>'children')::integer > v_cat.max_occupancy * v_rooms THEN
    RAISE EXCEPTION 'occupancy';
  END IF;
  -- Serialize sales per room type so simultaneous requests cannot oversell.
  PERFORM pg_advisory_xact_lock(hashtext('reservation-category:' || v_cat.id));
  SELECT count(*) INTO v_total FROM public.physical_rooms WHERE category_id = v_cat.id AND active;
  v_night := v_in;
  WHILE v_night < v_out LOOP
    SELECT COALESCE(sum(r.rooms), 0) INTO v_used FROM public.reservations r
      WHERE r.category_id = v_cat.id AND r.status IN ('pending', 'awaiting_payment', 'confirmed')
        AND r.check_in <= v_night AND r.check_out > v_night;
    SELECT count(DISTINCT b.room_id) INTO v_blocked FROM public.inventory_blocks b
      JOIN public.physical_rooms pr ON pr.id = b.room_id AND pr.category_id = v_cat.id AND pr.active
      WHERE b.start_date <= v_night AND b.end_date > v_night
        AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.room_id = b.room_id
          AND r.status IN ('pending', 'awaiting_payment', 'confirmed') AND r.check_in <= v_night AND r.check_out > v_night);
    IF v_total - v_used - v_blocked < v_rooms THEN RAISE EXCEPTION 'sold_out'; END IF;
    v_night := v_night + 1;
  END LOOP;
  LOOP
    v_ref := 'SP-';
    FOR i IN 1..6 LOOP v_ref := v_ref || substr(v_chars, 1 + floor(random() * length(v_chars))::integer, 1); END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.reservations WHERE reference = v_ref);
  END LOOP;
  INSERT INTO public.reservations (reference, category_id, rate_plan_id, check_in, check_out, nights, rooms, adults, children,
    guest_name, guest_email, guest_phone, guest_country, guest_arrival_time, guest_requests, guest_user_id,
    status, price, rate_plan_snapshot, source, client_request_id)
  VALUES (v_ref, v_cat.id, v_plan.id, v_in, v_out, v_out - v_in, v_rooms, (p->>'adults')::integer, (p->>'children')::integer,
    p->>'guest_name', lower(p->>'guest_email'), COALESCE(p->>'guest_phone', ''), COALESCE(p->>'guest_country', ''),
    COALESCE(p->>'guest_arrival_time', ''), COALESCE(p->>'guest_requests', ''), NULLIF(p->>'guest_user_id', '')::uuid,
    'pending', p->'price', jsonb_build_object('name', v_plan.name, 'cancellation', v_plan.cancellation, 'payment', v_plan.payment),
    'website', (p->>'client_request_id')::uuid);
  RETURN QUERY SELECT v_ref, true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_public_reservation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_reservation(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.guest_cancel_reservation(p_reference text, p_email text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE reference = upper(trim(p_reference)) AND guest_email = lower(trim(p_email)) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF r.rate_plan_snapshot->>'cancellation' <> 'flexible' OR r.check_in <= current_date
     OR NOT public.reservation_transition_allowed(r.status, 'cancelled') OR r.status = 'cancelled' THEN
    RAISE EXCEPTION 'not_cancellable';
  END IF;
  UPDATE public.reservations SET status = 'cancelled' WHERE id = r.id;
  INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('guest_cancel', r.reference, r.id, NULL);
  RETURN r.reference;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guest_cancel_reservation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_cancel_reservation(text, text) TO service_role;

-- ===== Storage: website photos =====
CREATE POLICY "Admins upload site media" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'site-media' AND public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins update site media" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'site-media' AND public.is_admin((SELECT auth.uid())));
CREATE POLICY "Admins delete site media" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'site-media' AND public.is_admin((SELECT auth.uid())));
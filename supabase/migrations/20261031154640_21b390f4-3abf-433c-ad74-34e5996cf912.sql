-- ===== Private schema for role helpers (not exposed through the Data API) =====
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;
ALTER FUNCTION public.has_role(uuid, public.app_role) SET SCHEMA app_private;
ALTER FUNCTION public.is_admin(uuid) SET SCHEMA app_private;
ALTER FUNCTION public.is_staff(uuid) SET SCHEMA app_private;
ALTER FUNCTION app_private.has_role(uuid, public.app_role) SET search_path = public;
ALTER FUNCTION app_private.is_admin(uuid) SET search_path = public;
ALTER FUNCTION app_private.is_staff(uuid) SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- Remove public definer functions; availability is served by the website server.
DROP FUNCTION IF EXISTS public.public_occupancy();
DROP FUNCTION IF EXISTS public.public_inventory_blocks();

-- Server-only tables: explicit deny rules document intent.
CREATE POLICY "No client access" ON public.request_rate_limits FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== Actor helper: who made a change (session user, or the server-supplied staff id) =====
CREATE OR REPLACE FUNCTION app_private.current_actor()
RETURNS uuid LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(auth.uid(), NULLIF(current_setting('app.actor', true), '')::uuid)
$$;
GRANT EXECUTE ON FUNCTION app_private.current_actor() TO authenticated, service_role;

-- ===== Rooms and rates =====
ALTER TABLE public.physical_rooms ADD COLUMN status text NOT NULL DEFAULT 'in_service'
  CHECK (status IN ('in_service', 'maintenance', 'out_of_service'));
ALTER TABLE public.physical_rooms ADD COLUMN notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500);
ALTER TABLE public.physical_rooms ADD CONSTRAINT physical_rooms_label_unique UNIQUE (label);

ALTER TABLE public.rate_plans ADD COLUMN min_nights integer NOT NULL DEFAULT 1 CHECK (min_nights BETWEEN 1 AND 60);
ALTER TABLE public.rate_plans ADD COLUMN max_nights integer NOT NULL DEFAULT 60 CHECK (max_nights BETWEEN 1 AND 60);
ALTER TABLE public.rate_plans ADD COLUMN seasonal_rates jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_nights_order CHECK (min_nights <= max_nights);

CREATE OR REPLACE FUNCTION public.validate_rate_plan()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE s jsonb; t jsonb; i integer; j integer; n integer;
BEGIN
  IF jsonb_typeof(NEW.seasonal_rates) <> 'array' THEN RAISE EXCEPTION 'invalid_seasons'; END IF;
  n := jsonb_array_length(NEW.seasonal_rates);
  IF n > 50 THEN RAISE EXCEPTION 'invalid_seasons'; END IF;
  FOR i IN 0..n - 1 LOOP
    s := NEW.seasonal_rates->i;
    IF (s->>'start') IS NULL OR (s->>'end') IS NULL OR (s->>'end')::date <= (s->>'start')::date
       OR COALESCE((s->>'nightlyRateMinor')::bigint, 0) <= 0 THEN
      RAISE EXCEPTION 'invalid_seasons';
    END IF;
    FOR j IN i + 1..n - 1 LOOP
      t := NEW.seasonal_rates->j;
      IF (s->>'start')::date < (t->>'end')::date AND (t->>'start')::date < (s->>'end')::date THEN
        RAISE EXCEPTION 'overlapping_seasons';
      END IF;
    END LOOP;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.validate_rate_plan() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER rate_plans_validate BEFORE INSERT OR UPDATE ON public.rate_plans FOR EACH ROW EXECUTE FUNCTION public.validate_rate_plan();

-- ===== Audit with actor and old/new values =====
ALTER TABLE public.audit_events ADD COLUMN data jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.log_reservation_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who uuid := app_private.current_actor();
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor, data)
    VALUES ('reservation_created', NEW.reference, NEW.id, who, jsonb_build_object('source', NEW.source, 'status', NEW.status));
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor, data)
    VALUES ('status_' || NEW.status, NEW.reference, NEW.id, who, jsonb_build_object('from', OLD.status, 'to', NEW.status));
  END IF;
  IF NEW.room_id IS DISTINCT FROM OLD.room_id THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor, data)
    VALUES ('room_assigned', NEW.reference, NEW.id, who, jsonb_build_object('from', OLD.room_id, 'to', NEW.room_id));
  END IF;
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor, data)
    VALUES ('staff_assigned', NEW.reference, NEW.id, who, jsonb_build_object('from', OLD.assigned_to, 'to', NEW.assigned_to));
  END IF;
  IF NEW.notes IS DISTINCT FROM OLD.notes THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor) VALUES ('notes_updated', NEW.reference, NEW.id, who);
  END IF;
  IF NEW.check_in IS DISTINCT FROM OLD.check_in OR NEW.check_out IS DISTINCT FROM OLD.check_out THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor, data)
    VALUES ('rescheduled', NEW.reference, NEW.id, who, jsonb_build_object(
      'old', jsonb_build_object('check_in', OLD.check_in, 'check_out', OLD.check_out, 'total_minor', OLD.price->'totalMinor'),
      'new', jsonb_build_object('check_in', NEW.check_in, 'check_out', NEW.check_out, 'total_minor', NEW.price->'totalMinor')));
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_payment_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ref text;
BEGIN
  SELECT reference INTO ref FROM public.reservations WHERE id = NEW.reservation_id;
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_events (action, detail, reservation_id, actor, data)
    VALUES (NEW.kind || '_' || NEW.status, ref, NEW.reservation_id, app_private.current_actor(),
      jsonb_build_object('amount_minor', NEW.amount_minor, 'currency', NEW.currency, 'method', NEW.method));
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_reservation_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    NEW.reference := OLD.reference; NEW.price := OLD.price; NEW.rate_plan_snapshot := OLD.rate_plan_snapshot;
    NEW.category_id := OLD.category_id; NEW.rate_plan_id := OLD.rate_plan_id;
    NEW.check_in := OLD.check_in; NEW.check_out := OLD.check_out; NEW.nights := OLD.nights; NEW.rooms := OLD.rooms;
    NEW.guest_user_id := OLD.guest_user_id; NEW.client_request_id := OLD.client_request_id;
    NEW.source := OLD.source; NEW.created_at := OLD.created_at;
  END IF;
  IF NOT public.reservation_transition_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'invalid_status_transition' USING DETAIL = OLD.status || ' -> ' || NEW.status;
  END IF;
  IF NEW.room_id IS NOT NULL AND NEW.room_id IS DISTINCT FROM OLD.room_id AND NOT EXISTS (
    SELECT 1 FROM public.physical_rooms WHERE id = NEW.room_id AND category_id = NEW.category_id AND active AND status = 'in_service') THEN
    RAISE EXCEPTION 'room_category_mismatch';
  END IF;
  IF NEW.room_id IS NOT NULL AND NEW.room_id IS DISTINCT FROM OLD.room_id AND EXISTS (
    SELECT 1 FROM public.inventory_blocks b WHERE b.room_id = NEW.room_id AND b.start_date < NEW.check_out AND NEW.check_in < b.end_date) THEN
    RAISE EXCEPTION 'room_blocked';
  END IF;
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NOT app_private.is_staff(NEW.assigned_to) THEN
    RAISE EXCEPTION 'assignee_not_staff';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ===== Shared locked availability check =====
CREATE OR REPLACE FUNCTION app_private.assert_available(p_category text, p_in date, p_out date, p_rooms integer, p_room text, p_exclude text)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_total integer; v_night date := p_in; v_used integer; v_blocked integer;
BEGIN
  SELECT count(*) INTO v_total FROM public.physical_rooms WHERE category_id = p_category AND active AND status = 'in_service';
  WHILE v_night < p_out LOOP
    SELECT COALESCE(sum(r.rooms), 0) INTO v_used FROM public.reservations r
      WHERE r.category_id = p_category AND r.status IN ('pending', 'awaiting_payment', 'confirmed')
        AND r.check_in <= v_night AND r.check_out > v_night AND r.id IS DISTINCT FROM p_exclude;
    SELECT count(DISTINCT b.room_id) INTO v_blocked FROM public.inventory_blocks b
      JOIN public.physical_rooms pr ON pr.id = b.room_id AND pr.category_id = p_category AND pr.active AND pr.status = 'in_service'
      WHERE b.start_date <= v_night AND b.end_date > v_night
        AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.room_id = b.room_id AND r.id IS DISTINCT FROM p_exclude
          AND r.status IN ('pending', 'awaiting_payment', 'confirmed') AND r.check_in <= v_night AND r.check_out > v_night);
    IF v_total - v_used - v_blocked < p_rooms THEN RAISE EXCEPTION 'sold_out'; END IF;
    v_night := v_night + 1;
  END LOOP;
  IF p_room IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.physical_rooms WHERE id = p_room AND category_id = p_category AND active AND status = 'in_service') THEN
      RAISE EXCEPTION 'room_unavailable';
    END IF;
    IF EXISTS (SELECT 1 FROM public.inventory_blocks b WHERE b.room_id = p_room AND b.start_date < p_out AND p_in < b.end_date)
       OR EXISTS (SELECT 1 FROM public.reservations r WHERE r.room_id = p_room AND r.id IS DISTINCT FROM p_exclude
         AND r.status IN ('pending', 'awaiting_payment', 'confirmed') AND r.check_in < p_out AND p_in < r.check_out) THEN
      RAISE EXCEPTION 'room_unavailable';
    END IF;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION app_private.assert_available(text, date, date, integer, text, text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION app_private.assert_available(text, date, date, integer, text, text) TO service_role;

-- ===== Create reservation (website or staff), server only =====
CREATE OR REPLACE FUNCTION public.create_public_reservation(p jsonb)
RETURNS TABLE (out_reference text, out_created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing text; v_cat record; v_plan record;
  v_in date := (p->>'check_in')::date; v_out date := (p->>'check_out')::date;
  v_rooms integer := (p->>'rooms')::integer; v_room text := NULLIF(p->>'room_id', '');
  v_source text := COALESCE(NULLIF(p->>'source', ''), 'website');
  v_status text := COALESCE(NULLIF(p->>'status', ''), 'pending');
  v_actor uuid := NULLIF(p->>'actor', '')::uuid;
  v_ref text; v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i integer;
BEGIN
  IF v_source NOT IN ('website', 'staff') OR v_status NOT IN ('pending', 'confirmed') OR (v_source = 'website' AND (v_status <> 'pending' OR v_room IS NOT NULL)) THEN
    RAISE EXCEPTION 'invalid_request';
  END IF;
  IF v_actor IS NOT NULL THEN PERFORM set_config('app.actor', v_actor::text, true); END IF;
  SELECT r.reference INTO v_existing FROM public.reservations r WHERE r.client_request_id = (p->>'client_request_id')::uuid;
  IF v_existing IS NOT NULL THEN RETURN QUERY SELECT v_existing, false; RETURN; END IF;
  SELECT * INTO v_cat FROM public.room_categories WHERE id = p->>'category_id' AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'category_unavailable'; END IF;
  SELECT * INTO v_plan FROM public.rate_plans WHERE id = p->>'rate_plan_id' AND category_id = v_cat.id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'rate_unavailable'; END IF;
  IF v_in < current_date OR v_out <= v_in OR v_out - v_in > 60 THEN RAISE EXCEPTION 'invalid_dates'; END IF;
  IF v_out - v_in < v_plan.min_nights OR v_out - v_in > v_plan.max_nights THEN RAISE EXCEPTION 'stay_length'; END IF;
  IF v_rooms < 1 OR v_rooms > 10 OR (v_room IS NOT NULL AND v_rooms <> 1) THEN RAISE EXCEPTION 'invalid_rooms'; END IF;
  IF (p->>'adults')::integer < 1 OR (p->>'adults')::integer + (p->>'children')::integer > v_cat.max_occupancy * v_rooms THEN
    RAISE EXCEPTION 'occupancy';
  END IF;
  -- Serialize sales per room type so simultaneous requests cannot oversell.
  PERFORM pg_advisory_xact_lock(hashtext('reservation-category:' || v_cat.id));
  PERFORM app_private.assert_available(v_cat.id, v_in, v_out, v_rooms, v_room, NULL);
  LOOP
    v_ref := 'SP-';
    FOR i IN 1..6 LOOP v_ref := v_ref || substr(v_chars, 1 + floor(random() * length(v_chars))::integer, 1); END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.reservations WHERE reference = v_ref);
  END LOOP;
  INSERT INTO public.reservations (reference, category_id, room_id, rate_plan_id, check_in, check_out, nights, rooms, adults, children,
    guest_name, guest_email, guest_phone, guest_country, guest_arrival_time, guest_requests, guest_user_id,
    status, price, rate_plan_snapshot, source, client_request_id, notes, assigned_to)
  VALUES (v_ref, v_cat.id, v_room, v_plan.id, v_in, v_out, v_out - v_in, v_rooms, (p->>'adults')::integer, (p->>'children')::integer,
    p->>'guest_name', lower(p->>'guest_email'), COALESCE(p->>'guest_phone', ''), COALESCE(p->>'guest_country', ''),
    COALESCE(p->>'guest_arrival_time', ''), COALESCE(p->>'guest_requests', ''), NULLIF(p->>'guest_user_id', '')::uuid,
    v_status, p->'price', jsonb_build_object('name', v_plan.name, 'cancellation', v_plan.cancellation, 'payment', v_plan.payment),
    v_source, (p->>'client_request_id')::uuid, COALESCE(p->>'notes', ''), CASE WHEN v_source = 'staff' THEN v_actor END);
  RETURN QUERY SELECT v_ref, true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_public_reservation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_reservation(jsonb) TO service_role;

-- ===== Reschedule, server only (caller verified as staff by the server) =====
CREATE OR REPLACE FUNCTION public.reschedule_reservation(p_id text, p_check_in date, p_check_out date, p_price jsonb, p_actor uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; v_plan record;
BEGIN
  PERFORM set_config('app.actor', p_actor::text, true);
  SELECT * INTO r FROM public.reservations WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF r.status NOT IN ('pending', 'awaiting_payment', 'confirmed') THEN RAISE EXCEPTION 'not_reschedulable'; END IF;
  IF p_check_in < current_date OR p_check_out <= p_check_in OR p_check_out - p_check_in > 60 THEN RAISE EXCEPTION 'invalid_dates'; END IF;
  SELECT * INTO v_plan FROM public.rate_plans WHERE id = r.rate_plan_id;
  IF FOUND AND (p_check_out - p_check_in < v_plan.min_nights OR p_check_out - p_check_in > v_plan.max_nights) THEN RAISE EXCEPTION 'stay_length'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('reservation-category:' || r.category_id));
  PERFORM app_private.assert_available(r.category_id, p_check_in, p_check_out, r.rooms, r.room_id, r.id);
  UPDATE public.reservations SET check_in = p_check_in, check_out = p_check_out, nights = p_check_out - p_check_in, price = p_price WHERE id = r.id;
  RETURN r.reference;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reschedule_reservation(text, date, date, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_reservation(text, date, date, jsonb, uuid) TO service_role;

-- ===== Contact messages =====
CREATE TABLE public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 120),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived')),
  client_request_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_messages_created_idx ON public.contact_messages(created_at DESC);
GRANT SELECT, UPDATE, DELETE ON public.contact_messages TO authenticated;
GRANT ALL ON public.contact_messages TO service_role;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read messages" ON public.contact_messages FOR SELECT TO authenticated USING (app_private.is_staff((SELECT auth.uid())));
CREATE POLICY "Staff update messages" ON public.contact_messages FOR UPDATE TO authenticated
  USING (app_private.is_staff((SELECT auth.uid()))) WITH CHECK (app_private.is_staff((SELECT auth.uid())));
CREATE POLICY "Staff delete messages" ON public.contact_messages FOR DELETE TO authenticated USING (app_private.is_staff((SELECT auth.uid())));
CREATE OR REPLACE FUNCTION public.guard_contact_message()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    NEW.name := OLD.name; NEW.email := OLD.email; NEW.phone := OLD.phone; NEW.subject := OLD.subject;
    NEW.message := OLD.message; NEW.created_at := OLD.created_at; NEW.client_request_id := OLD.client_request_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_contact_message() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER contact_messages_guard BEFORE UPDATE ON public.contact_messages FOR EACH ROW EXECUTE FUNCTION public.guard_contact_message();

-- ===== CAPTCHA token reuse protection (server only) =====
CREATE TABLE public.used_captcha_tokens (
  token_hash text PRIMARY KEY,
  used_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.used_captcha_tokens TO service_role;
ALTER TABLE public.used_captcha_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No client access" ON public.used_captcha_tokens FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== Notification settings and email outbox =====
CREATE TABLE public.notification_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  send_request_received boolean NOT NULL DEFAULT true,
  send_confirmed boolean NOT NULL DEFAULT true,
  send_rejected boolean NOT NULL DEFAULT true,
  send_cancelled boolean NOT NULL DEFAULT true,
  send_dates_changed boolean NOT NULL DEFAULT true,
  sender_name text NOT NULL DEFAULT 'Siwa Palace' CHECK (char_length(sender_name) BETWEEN 1 AND 80),
  reply_to text NOT NULL DEFAULT '' CHECK (char_length(reply_to) <= 254),
  staff_alert_email text NOT NULL DEFAULT '' CHECK (char_length(staff_alert_email) <= 254),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.notification_settings (id) VALUES (true);
GRANT SELECT, UPDATE ON public.notification_settings TO authenticated;
GRANT ALL ON public.notification_settings TO service_role;
ALTER TABLE public.notification_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read notification settings" ON public.notification_settings FOR SELECT TO authenticated USING (app_private.is_staff((SELECT auth.uid())));
CREATE POLICY "Admins update notification settings" ON public.notification_settings FOR UPDATE TO authenticated
  USING (app_private.is_admin((SELECT auth.uid()))) WITH CHECK (app_private.is_admin((SELECT auth.uid())));
CREATE TRIGGER notification_settings_touch BEFORE UPDATE ON public.notification_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id text REFERENCES public.reservations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('request_received', 'confirmed', 'rejected', 'cancelled', 'dates_changed', 'staff_new_booking', 'staff_new_message')),
  dedupe_key text NOT NULL UNIQUE,
  to_email text NOT NULL CHECK (char_length(to_email) <= 254),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text NOT NULL DEFAULT '',
  provider_message_id text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX email_outbox_pending_idx ON public.email_outbox(status, next_attempt_at);
GRANT SELECT ON public.email_outbox TO authenticated;
GRANT ALL ON public.email_outbox TO service_role;
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read email log" ON public.email_outbox FOR SELECT TO authenticated USING (app_private.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.enqueue_reservation_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_kind text; v_key text; v_cat record; v_settings record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_kind := CASE WHEN NEW.status = 'confirmed' THEN 'confirmed' ELSE 'request_received' END;
    v_key := NEW.id || ':' || v_kind;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'confirmed' THEN
    v_kind := 'confirmed'; v_key := NEW.id || ':confirmed';
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'cancelled' THEN
    -- A pending request turned down by staff is a rejection; anything else is a cancellation.
    v_kind := CASE WHEN OLD.status IN ('pending', 'awaiting_payment', 'payment_failed') AND app_private.current_actor() IS NOT NULL THEN 'rejected' ELSE 'cancelled' END;
    v_key := NEW.id || ':cancelled';
  ELSIF NEW.check_in IS DISTINCT FROM OLD.check_in OR NEW.check_out IS DISTINCT FROM OLD.check_out THEN
    v_kind := 'dates_changed'; v_key := NEW.id || ':dates:' || NEW.check_in || ':' || NEW.check_out;
  ELSE
    RETURN NEW;
  END IF;
  SELECT name INTO v_cat FROM public.room_categories WHERE id = NEW.category_id;
  INSERT INTO public.email_outbox (reservation_id, kind, dedupe_key, to_email, payload)
  VALUES (NEW.id, v_kind, v_key, NEW.guest_email, jsonb_build_object(
    'reference', NEW.reference, 'guest_name', NEW.guest_name, 'room_name', v_cat.name, 'check_in', NEW.check_in, 'check_out', NEW.check_out,
    'nights', NEW.nights, 'adults', NEW.adults, 'children', NEW.children, 'rooms', NEW.rooms, 'status', NEW.status,
    'total_minor', NEW.price->'totalMinor', 'currency', COALESCE(NEW.price->>'currency', 'EGP'),
    'old_check_in', CASE WHEN TG_OP = 'UPDATE' THEN OLD.check_in END, 'old_check_out', CASE WHEN TG_OP = 'UPDATE' THEN OLD.check_out END,
    'old_total_minor', CASE WHEN TG_OP = 'UPDATE' THEN OLD.price->'totalMinor' END))
  ON CONFLICT (dedupe_key) DO NOTHING;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v_settings FROM public.notification_settings WHERE id;
    IF FOUND AND v_settings.staff_alert_email <> '' THEN
      INSERT INTO public.email_outbox (reservation_id, kind, dedupe_key, to_email, payload)
      VALUES (NEW.id, 'staff_new_booking', NEW.id || ':staff_new_booking', v_settings.staff_alert_email,
        jsonb_build_object('reference', NEW.reference, 'guest_name', NEW.guest_name, 'room_name', v_cat.name, 'check_in', NEW.check_in,
          'check_out', NEW.check_out, 'status', NEW.status, 'source', NEW.source))
      ON CONFLICT (dedupe_key) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enqueue_reservation_email() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reservations_enqueue_email AFTER INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.enqueue_reservation_email();

-- Staff cancellations set the actor through the session; guest cancellations run without an actor.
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
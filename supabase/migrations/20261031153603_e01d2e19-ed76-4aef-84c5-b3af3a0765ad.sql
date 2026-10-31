CREATE OR REPLACE FUNCTION public.guard_user_roles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.granted_by := COALESCE(auth.uid(), NEW.granted_by);
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  -- Dashboard users cannot remove the last admin; owner-level maintenance (no app session) may.
  IF auth.uid() IS NOT NULL AND OLD.role = 'admin' AND (SELECT count(*) FROM public.user_roles WHERE role = 'admin') <= 1 THEN
    RAISE EXCEPTION 'last_admin' USING HINT = 'At least one admin must remain.';
  END IF;
  RETURN OLD;
END;
$$;
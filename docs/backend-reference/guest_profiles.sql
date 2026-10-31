CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  country text NOT NULL DEFAULT '' CHECK (char_length(country) <= 80),
  avatar_url text NOT NULL DEFAULT '' CHECK (char_length(avatar_url) <= 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Guests read their own profile" ON public.profiles FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id);
CREATE POLICY "Guests update their own profile" ON public.profiles FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = id) WITH CHECK ((SELECT auth.uid()) = id);
CREATE FUNCTION public.create_guest_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (NEW.id, left(coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''), 120), left(coalesce(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', ''), 2048));
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_guest_profile() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_guest_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.create_guest_profile();
CREATE FUNCTION public.touch_guest_profile() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.touch_guest_profile() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_guest_profile_update BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_guest_profile();
INSERT INTO public.profiles (id, full_name, avatar_url)
SELECT id, left(coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', ''), 120), left(coalesce(raw_user_meta_data->>'avatar_url', raw_user_meta_data->>'picture', ''), 2048) FROM auth.users;

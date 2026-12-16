-- 0005: private storage metadata completion, SSE domain-event log, and
-- PostgreSQL role separation (migrator / runtime / backup) with PUBLIC
-- revoked. Passwords are never in migrations: backend/db/bootstrap-roles.sql
-- (run once by the cluster superuser, wired as a Docker init script for a
-- fresh staging volume) creates the LOGIN roles with operator-supplied
-- passwords, transfers database/schema/object ownership to siwa_migrator,
-- and sets connection limits. This migration only creates the roles as
-- NOLOGIN if they are missing (local/test clusters) and applies grants, so
-- it can run as siwa_migrator (object owner) in staging/production.

-- ---------------------------------------------------------------- storage --
-- Binaries live on a private filesystem volume behind the backend; this
-- table is the authorization/metadata record. There is no public bucket:
-- downloads require a short-lived HMAC-signed URL minted by the backend.
ALTER TABLE storage_objects
  ADD COLUMN original_filename text NOT NULL DEFAULT ''
    CHECK (char_length(original_filename) <= 255),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT storage_objects_content_type_allowlist
    CHECK (content_type IN (
      'image/jpeg', 'image/png', 'image/webp', 'image/avif',
      'video/mp4', 'video/webm'
    )) NOT VALID,
  ADD CONSTRAINT storage_objects_size_limit
    CHECK (size_bytes BETWEEN 1 AND 52428800) NOT VALID,
  ADD CONSTRAINT storage_objects_sha256_format
    CHECK (sha256 IS NOT NULL AND sha256 ~ '^[0-9a-f]{64}$') NOT VALID;
-- NOT VALID: any pre-existing metadata-only rows cannot block the migration;
-- the checks still bind every new insert/update. Validate after cleanup:
--   ALTER TABLE storage_objects VALIDATE CONSTRAINT <name>;

-- Gallery items may reference a stored object; the public projection then
-- mints a short-lived signed URL instead of exposing a permanent link.
-- RESTRICT: a referenced object cannot be deleted out from under the site.
ALTER TABLE gallery_items
  ADD COLUMN storage_object_id uuid REFERENCES storage_objects(id) ON DELETE RESTRICT;
CREATE INDEX gallery_items_storage_object_idx ON gallery_items(storage_object_id);

-- ------------------------------------------------------------- SSE events --
-- Append-only invalidation log for Server-Sent Events. Rows carry only
-- resource/action/subject id, never row payloads, so no guest PII can leak
-- through the stream. Audience is enforced again at read time:
--   public -> anyone (published/visible/active changes, occupancy only)
--   staff  -> verified staff/admin sessions
--   admin  -> verified admin sessions (admin stream also receives staff)
CREATE TABLE domain_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  audience text NOT NULL CHECK (audience IN ('public', 'staff', 'admin')),
  resource text NOT NULL CHECK (char_length(resource) BETWEEN 1 AND 64),
  action text NOT NULL CHECK (action IN ('created', 'updated', 'deleted', 'changed')),
  subject_id text CHECK (subject_id IS NULL OR char_length(subject_id) <= 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX domain_events_audience_id_idx ON domain_events(audience, id);
CREATE INDEX domain_events_created_idx ON domain_events(created_at);

CREATE OR REPLACE FUNCTION emit_domain_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  audience_arg text := TG_ARGV[0];
  resource_arg text := TG_ARGV[1];
  action_arg text;
  subject_arg text;
  public_visible boolean;
  new_status text;
  old_status text;
  new_flag boolean;
  old_flag boolean;
BEGIN
  action_arg := CASE TG_OP
    WHEN 'INSERT' THEN 'created'
    WHEN 'UPDATE' THEN 'updated'
    ELSE 'deleted'
  END;

  -- NEW is unassigned on DELETE and OLD on INSERT; never reference the
  -- missing record.
  IF TG_TABLE_NAME IN ('site_settings', 'booking_settings', 'notification_settings') THEN
    subject_arg := NULL;
  ELSIF TG_TABLE_NAME = 'user_roles' THEN
    subject_arg := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  ELSIF TG_OP = 'DELETE' THEN
    subject_arg := OLD.id::text;
  ELSE
    subject_arg := NEW.id::text;
  END IF;

  IF audience_arg = 'public' THEN
    -- Draft/hidden/inactive rows must not even reveal their existence or id
    -- to anonymous subscribers. Emit only when the row is (or just stopped
    -- being) publicly visible, so unpublishing still invalidates caches.
    IF TG_TABLE_NAME IN ('site_content', 'faqs') THEN
      IF TG_OP <> 'DELETE' THEN new_status := NEW.status; END IF;
      IF TG_OP <> 'INSERT' THEN old_status := OLD.status; END IF;
      public_visible := COALESCE(new_status = 'published', false)
                         OR COALESCE(old_status = 'published', false);
    ELSIF TG_TABLE_NAME = 'gallery_items' THEN
      IF TG_OP <> 'DELETE' THEN new_flag := NEW.visible; END IF;
      IF TG_OP <> 'INSERT' THEN old_flag := OLD.visible; END IF;
      public_visible := COALESCE(new_flag, false) OR COALESCE(old_flag, false);
    ELSIF TG_TABLE_NAME IN ('room_categories', 'rate_plans') THEN
      IF TG_OP <> 'DELETE' THEN new_flag := NEW.active; END IF;
      IF TG_OP <> 'INSERT' THEN old_flag := OLD.active; END IF;
      public_visible := COALESCE(new_flag, false) OR COALESCE(old_flag, false);
    ELSE
      public_visible := true;
    END IF;
    IF NOT public_visible THEN
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
  END IF;

  INSERT INTO domain_events (audience, resource, action, subject_id)
  VALUES (audience_arg, resource_arg, action_arg, subject_arg);
  PERFORM pg_notify('siwa_domain_events', currval('domain_events_id_seq')::text);

  -- Occupancy-affecting staff changes also invalidate the public occupancy
  -- view, with no subject id and no reservation data.
  IF TG_TABLE_NAME IN ('reservations', 'inventory_blocks', 'physical_rooms', 'inventory_holds') THEN
    INSERT INTO domain_events (audience, resource, action, subject_id)
    VALUES ('public', 'occupancy', 'changed', NULL);
    PERFORM pg_notify('siwa_domain_events', currval('domain_events_id_seq')::text);
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER room_categories_events AFTER INSERT OR UPDATE OR DELETE ON room_categories
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('public', 'room_categories');
CREATE TRIGGER rate_plans_events AFTER INSERT OR UPDATE OR DELETE ON rate_plans
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('public', 'rate_plans');
CREATE TRIGGER site_content_events AFTER INSERT OR UPDATE OR DELETE ON site_content
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('public', 'site_content');
CREATE TRIGGER faqs_events AFTER INSERT OR UPDATE OR DELETE ON faqs
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('public', 'faqs');
CREATE TRIGGER gallery_items_events AFTER INSERT OR UPDATE OR DELETE ON gallery_items
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('public', 'gallery_items');
CREATE TRIGGER site_settings_events AFTER INSERT OR UPDATE OR DELETE ON site_settings
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('public', 'site_settings');
CREATE TRIGGER physical_rooms_events AFTER INSERT OR UPDATE OR DELETE ON physical_rooms
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('staff', 'physical_rooms');
CREATE TRIGGER inventory_blocks_events AFTER INSERT OR UPDATE OR DELETE ON inventory_blocks
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('staff', 'inventory_blocks');
CREATE TRIGGER reservations_events AFTER INSERT OR UPDATE OR DELETE ON reservations
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('staff', 'reservations');
CREATE TRIGGER contact_messages_events AFTER INSERT OR UPDATE OR DELETE ON contact_messages
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('staff', 'contact_messages');
CREATE TRIGGER payments_events AFTER INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'payments');
CREATE TRIGGER booking_settings_events AFTER INSERT OR UPDATE OR DELETE ON booking_settings
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'booking_settings');
CREATE TRIGGER notification_settings_events AFTER INSERT OR UPDATE OR DELETE ON notification_settings
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'notification_settings');
CREATE TRIGGER storage_objects_events AFTER INSERT OR UPDATE OR DELETE ON storage_objects
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'storage_objects');
CREATE TRIGGER user_roles_events AFTER INSERT OR UPDATE OR DELETE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'user_roles');
CREATE TRIGGER invitations_events AFTER INSERT OR UPDATE OR DELETE ON invitations
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'invitations');

-- inventory_holds arrives in 0004; guard so this migration also applies on a
-- database where 0004 has not landed yet.
DO $$
BEGIN
  IF to_regclass('public.inventory_holds') IS NOT NULL THEN
    EXECUTE 'CREATE TRIGGER inventory_holds_events
               AFTER INSERT OR UPDATE OR DELETE ON inventory_holds
               FOR EACH ROW EXECUTE FUNCTION emit_domain_event(''staff'', ''inventory_holds'')';
  END IF;
END;
$$;

-- ---------------------------------------------------------- DB role split --
-- siwa_migrator: owns the database/schema/objects, runs migrations only.
-- siwa_runtime:  the API process. DML only, no DDL, no ownership.
-- siwa_backup:   pg_dump. SELECT only.
-- None of them is superuser/createdb/createrole/replication/bypassrls;
-- bootstrap-roles.sql enforces those attributes and the LOGIN passwords.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_migrator') THEN
    CREATE ROLE siwa_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    CREATE ROLE siwa_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    CREATE ROLE siwa_backup NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
  END IF;
END;
$$;

-- PUBLIC gets nothing: no connect, no schema create/usage, no table,
-- sequence, or function privileges.
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO siwa_migrator, siwa_runtime, siwa_backup',
                 current_database());
END;
$$;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO siwa_runtime, siwa_backup;
GRANT ALL ON SCHEMA public TO siwa_migrator;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO siwa_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO siwa_backup;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO siwa_runtime;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO siwa_backup;
GRANT ALL ON ALL TABLES IN SCHEMA public TO siwa_migrator;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO siwa_migrator;

-- Append-only / operator-owned records stay that way for the runtime role:
-- it may append audit and domain events and read migration state, but it
-- cannot rewrite history or fake an applied migration.
REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM siwa_runtime;
REVOKE UPDATE, DELETE ON audit_events FROM siwa_runtime;
REVOKE UPDATE, DELETE ON domain_events FROM siwa_runtime;

-- Future objects created by the migrator inherit the same split, and future
-- functions are not executable by PUBLIC (grant explicitly per function if
-- the runtime ever needs one; trigger functions need no direct grant).
ALTER DEFAULT PRIVILEGES FOR ROLE siwa_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO siwa_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE siwa_migrator IN SCHEMA public
  GRANT SELECT ON TABLES TO siwa_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE siwa_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO siwa_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE siwa_migrator IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO siwa_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE siwa_migrator IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

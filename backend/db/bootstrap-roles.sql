-- One-time (idempotent) database role bootstrap. Run as the cluster
-- superuser (the POSTGRES_USER bootstrap account) against the application
-- database, with passwords supplied as psql variables from the secret store:
--
--   psql -v ON_ERROR_STOP=1 \
--     -v migrator_password="$SIWA_MIGRATOR_PASSWORD" \
--     -v runtime_password="$SIWA_RUNTIME_PASSWORD" \
--     -v backup_password="$SIWA_BACKUP_PASSWORD" \
--     -f backend/db/bootstrap-roles.sql
--
-- backend/db/bootstrap-roles.sh wraps exactly that; docker-compose.staging.yml
-- runs it as a PostgreSQL init script on a fresh volume. Passwords never
-- appear in Git or in migrations. Grants themselves live in migration 0005;
-- this script owns what a migration cannot: LOGIN passwords, role attributes,
-- and ownership transfer to siwa_migrator.
--
--   siwa_migrator  owns database/schema/objects, runs migrations only
--   siwa_runtime   API process, DML only (grants in 0005)
--   siwa_backup    pg_dump, SELECT only (grants in 0005)

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_migrator') THEN
    CREATE ROLE siwa_migrator;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    CREATE ROLE siwa_runtime;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    CREATE ROLE siwa_backup;
  END IF;
END;
$$;

SELECT format(
  'ALTER ROLE siwa_migrator LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB '
  'NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5',
  :'migrator_password') \gexec
SELECT format(
  'ALTER ROLE siwa_runtime LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB '
  'NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20',
  :'runtime_password') \gexec
SELECT format(
  'ALTER ROLE siwa_backup LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB '
  'NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2',
  :'backup_password') \gexec

ALTER ROLE siwa_migrator SET search_path = public;
ALTER ROLE siwa_runtime SET search_path = public;
ALTER ROLE siwa_backup SET search_path = public;
-- The runtime role must never hold a transaction open indefinitely or run
-- away with a query on the small staging host.
ALTER ROLE siwa_runtime SET statement_timeout = '30s';
ALTER ROLE siwa_runtime SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE siwa_backup SET statement_timeout = '0';

-- Ownership: migrator owns the database and the public schema so migrations
-- (including CREATE EXTENSION for trusted extensions and future DDL) never
-- need the superuser. PUBLIC loses connect and schema rights here and table
-- rights in migration 0005.
SELECT format('ALTER DATABASE %I OWNER TO siwa_migrator', current_database()) \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format(
  'GRANT CONNECT ON DATABASE %I TO siwa_migrator, siwa_runtime, siwa_backup',
  current_database()) \gexec
ALTER SCHEMA public OWNER TO siwa_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO siwa_runtime, siwa_backup;
GRANT ALL ON SCHEMA public TO siwa_migrator;

-- Transfer any pre-existing objects (database created before role
-- separation) to the migrator so future migrations can alter them.
DO $$
DECLARE obj record;
BEGIN
  FOR obj IN
    SELECT c.relname, c.relkind
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  LOOP
    IF obj.relkind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE public.%I OWNER TO siwa_migrator', obj.relname);
    ELSIF obj.relkind IN ('v', 'm') THEN
      EXECUTE format('ALTER VIEW public.%I OWNER TO siwa_migrator', obj.relname);
    ELSIF obj.relkind = 'f' THEN
      EXECUTE format('ALTER FOREIGN TABLE public.%I OWNER TO siwa_migrator', obj.relname);
    ELSE
      EXECUTE format('ALTER TABLE public.%I OWNER TO siwa_migrator', obj.relname);
    END IF;
  END LOOP;
  FOR obj IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO siwa_migrator', obj.sig);
  END LOOP;
END;
$$;

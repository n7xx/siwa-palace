-- 0008: bounded domain_events pruning for the opt-in maintenance worker.
--
-- Migration 0005 deliberately revoked UPDATE/DELETE on domain_events from
-- siwa_runtime: the SSE log is append-only for the API process and it must
-- not be able to rewrite history. That stays true. This migration does NOT
-- grant DELETE back; instead it adds one narrow SECURITY DEFINER function,
-- owned by the migrator, that can only delete rows older than a validated
-- retention floor, in a validated bounded batch. The runtime role gets
-- EXECUTE on that function and nothing else, so even a compromised API
-- process cannot prune recent events (retention floor 7 days protects
-- Last-Event-ID replay) or delete unboundedly (batch cap 10000).
--
-- The function is inert until the maintenance worker is explicitly enabled
-- (MAINTENANCE_ENABLED=true, default off); creating it changes no behavior.

CREATE OR REPLACE FUNCTION prune_domain_events(
  retention_days integer,
  batch_size integer
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  deleted integer;
BEGIN
  IF retention_days IS NULL OR retention_days < 7 OR retention_days > 3650 THEN
    RAISE EXCEPTION 'retention_days must be between 7 and 3650'
      USING ERRCODE = '22023';
  END IF;
  IF batch_size IS NULL OR batch_size < 1 OR batch_size > 10000 THEN
    RAISE EXCEPTION 'batch_size must be between 1 and 10000'
      USING ERRCODE = '22023';
  END IF;
  WITH expired AS (
    SELECT id
      FROM domain_events
     WHERE created_at < now() - make_interval(days => retention_days)
     ORDER BY created_at, id
     LIMIT batch_size
       FOR UPDATE SKIP LOCKED
  )
  DELETE FROM domain_events AS events
   USING expired
   WHERE events.id = expired.id;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;

REVOKE ALL ON FUNCTION prune_domain_events(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION prune_domain_events(integer, integer) TO siwa_runtime;

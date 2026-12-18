-- Audit log querying indexes and bounded retention pruning.
-- Runtime remains unable to UPDATE/DELETE audit_events directly (0005).
CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_events_subject_created_idx ON audit_events(subject_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_entity_created_idx ON audit_events(split_part(action, '.', 1), created_at DESC);
CREATE OR REPLACE FUNCTION prune_audit_events(retention_days integer, batch_size integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE deleted integer;
BEGIN
  IF retention_days IS NULL OR retention_days < 365 OR retention_days > 3650 THEN
    RAISE EXCEPTION 'retention_days must be between 365 and 3650' USING ERRCODE='22023';
  END IF;
  IF batch_size IS NULL OR batch_size < 1 OR batch_size > 10000 THEN
    RAISE EXCEPTION 'batch_size must be between 1 and 10000' USING ERRCODE='22023';
  END IF;
  WITH expired AS (
    SELECT id FROM audit_events
    WHERE created_at < now() - make_interval(days => retention_days)
    ORDER BY created_at, id LIMIT batch_size FOR UPDATE SKIP LOCKED
  )
  DELETE FROM audit_events a USING expired WHERE a.id = expired.id;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END $$;
REVOKE ALL ON FUNCTION prune_audit_events(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION prune_audit_events(integer, integer) TO siwa_runtime;

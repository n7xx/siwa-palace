-- 0031: reversible account disable (Instinct #61) and account status (#62).
--
-- Disabling is not deletion: the user row, roles, profile, provider
-- accounts and reservation history stay exactly as they are. The backend
-- refuses to mint a new session for a disabled account (Better Auth
-- session-create hook), deletes every live session in the same
-- transaction that sets disabled_at, and re-checks disabled_at on every
-- authenticated request, so a session created in a race with the disable
-- still grants nothing. Re-enabling only clears these two columns; old
-- sessions are never restored.

ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS disabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS disabled_by text REFERENCES "user"(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS user_disabled_idx
  ON "user"(disabled_at) WHERE disabled_at IS NOT NULL;

-- The last-admin guard (0001) must count only enabled admins: a disabled
-- admin cannot sign in, so revoking/deleting the last enabled admin while
-- another admin is disabled would lock the dashboard. Removing the role
-- of a disabled admin stays allowed while an enabled admin remains.
CREATE OR REPLACE FUNCTION guard_last_admin() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.role = 'admin'
     AND EXISTS (SELECT 1 FROM "user" WHERE id = OLD.user_id AND disabled_at IS NULL)
     AND (SELECT count(*) FROM user_roles r JOIN "user" u ON u.id = r.user_id
           WHERE r.role = 'admin' AND u.disabled_at IS NULL) <= 1 THEN
    RAISE EXCEPTION 'last_admin' USING HINT = 'At least one enabled admin must remain.';
  END IF;
  RETURN OLD;
END;
$$;

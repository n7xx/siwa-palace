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

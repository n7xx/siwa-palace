-- 0042: Sudo Mode for user management + 30-day user trash.
--
-- Numbering note: 0041 was reserved by a parallel task when this branch
-- was cut from 0040, so this migration deliberately starts at 0042. If
-- the parallel 0041 does not land first (or lands with different
-- content), renumber this file to the next free slot before merging;
-- the migration runner applies files in filename order and records the
-- filename, so two branches must never ship different 0042 files.
--
-- Sudo Mode: a server-side, session-bound elevation for exactly one
-- scope ('user-management') and exactly ten minutes. It is opened only
-- with a fresh reauth proof (Google reauth grant or local password) and
-- never authorizes actions on another admin account: creating an admin,
-- disabling/enabling/resetting/revoking/trashing/restoring an admin, and
-- every permanent deletion still need their own fresh, operation-bound
-- reauth grant. The row cascades away with its Better Auth session, so
-- logout and session revocation close sudo even if no explicit close
-- ran; password/role changes close it explicitly in the API layer.
--
-- User trash: the everyday DELETE /api/admin/users/:id becomes a soft
-- delete. The account is disabled immediately, every session and unused
-- reauth proof is revoked, ordinary user/team lists hide it, and login
-- stays blocked (disabled_at plus the deleted_at checks in the session
-- hook and currentIdentity). The row, roles, profile and history stay
-- for 30 days so an admin can restore it; restoring returns the exact
-- pre-trash disabled state captured below. Email and username reuse is
-- blocked for the whole trash window because the user/team_credentials
-- rows (and their unique identifiers) still exist, and the API refuses
-- to create or invite a replacement identifier with user_in_trash /
-- identifier_in_trash. Permanent deletion is only possible from trash,
-- behind a fresh permanent_delete_user reauth grant and a typed
-- identifier confirmation, or by the bounded purge after purge_after.

ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purge_after timestamptz,
  ADD COLUMN IF NOT EXISTS pre_trash_disabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS pre_trash_disabled_by text REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE "user" DROP CONSTRAINT IF EXISTS user_trash_state_check;
ALTER TABLE "user" ADD CONSTRAINT user_trash_state_check CHECK (
  (deleted_at IS NULL AND deleted_by IS NULL AND purge_after IS NULL
    AND pre_trash_disabled_at IS NULL AND pre_trash_disabled_by IS NULL)
  OR (deleted_at IS NOT NULL AND purge_after IS NOT NULL AND purge_after > deleted_at)
);

CREATE INDEX IF NOT EXISTS user_trash_purge_idx
  ON "user"(purge_after) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS sudo_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  -- Strict session binding: sudo dies with the exact Better Auth
  -- session that opened it (logout, revocation, disable, trash).
  session_id text NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope = 'user-management'),
  auth_method text NOT NULL CHECK (auth_method IN ('password', 'google')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  closed_at timestamptz,
  closed_reason text CHECK (
    closed_reason IS NULL OR closed_reason IN (
      'explicit', 'expired', 'replaced', 'logout', 'password_change',
      'password_reset', 'role_revoked', 'session_revocation',
      'account_disabled', 'account_trashed'
    )
  ),
  CHECK (expires_at > opened_at),
  CHECK ((closed_at IS NULL) = (closed_reason IS NULL))
);

-- At most one open sudo row per admin session and scope. Expired rows
-- are closed by the API before a replacement row is inserted.
CREATE UNIQUE INDEX IF NOT EXISTS sudo_sessions_one_open_idx
  ON sudo_sessions(user_id, session_id, scope) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS sudo_sessions_user_idx
  ON sudo_sessions(user_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS sudo_sessions_expiry_idx
  ON sudo_sessions(expires_at) WHERE closed_at IS NULL;

REVOKE ALL ON sudo_sessions FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON sudo_sessions TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON sudo_sessions TO siwa_backup;
  END IF;
END $$;

-- New operation-bound reauth actions. open_sudo is subjectless (like
-- create_user); delete_admin_user is deliberately distinct from the
-- non-admin delete_user so a sudo-era or non-admin confirmation can
-- never be spent on trashing an admin, and permanent_delete_user is
-- distinct from both so only a fresh, trash-specific confirmation can
-- hard-delete. restore_user binds an admin restore (non-admin restores
-- may ride sudo).
ALTER TABLE google_reauth_challenges
  DROP CONSTRAINT IF EXISTS google_reauth_challenges_action_check;
ALTER TABLE google_reauth_challenges
  ADD CONSTRAINT google_reauth_challenges_action_check
  CHECK (action IS NULL OR action IN (
    'delete_user', 'delete_admin_user', 'permanent_delete_user',
    'restore_user', 'open_sudo', 'revoke_role', 'create_user',
    'reset_password', 'disable_user', 'enable_user', 'change_email'
  ));
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_action_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_action_check
  CHECK (action IS NULL OR action IN (
    'delete_user', 'delete_admin_user', 'permanent_delete_user',
    'restore_user', 'open_sudo', 'revoke_role', 'create_user',
    'reset_password', 'disable_user', 'enable_user', 'change_email'
  ));

-- The last-admin guard counts only admins who can actually sign in:
-- enabled and not in trash. Removing the role of a disabled/trashed
-- admin stays allowed while one usable admin remains.
CREATE OR REPLACE FUNCTION guard_last_admin() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.role = 'admin'
     AND EXISTS (
       SELECT 1 FROM "user"
        WHERE id = OLD.user_id AND disabled_at IS NULL AND deleted_at IS NULL
     )
     AND (SELECT count(*) FROM user_roles r JOIN "user" u ON u.id = r.user_id
           WHERE r.role = 'admin' AND u.disabled_at IS NULL AND u.deleted_at IS NULL) <= 1 THEN
    RAISE EXCEPTION 'last_admin' USING HINT = 'At least one enabled admin must remain.';
  END IF;
  RETURN OLD;
END;
$$;

-- 0044: password-only reauthentication; Sudo Mode, Google reauth and
-- passkey step-up are retired (owner decision).
--
-- Every sensitive operation now needs its own fresh, single-use grant
-- minted by POST /api/reauth after verifying the admin's own internal
-- password (the same credential used for email sign-in; Google-only
-- admins set one through POST /api/me/set-password). There is no
-- elevation window and no provider-minted grant: a grant row with a
-- provider_id is only ever a link-account grant (purpose 'link',
-- consumed by the Better Auth account-create hook when linking
-- Google/Apple, which stays supported for sign-in/linking).
--
-- Grants are also bound to the exact Better Auth session that minted
-- them (session_id below, cascading away with that session), so a
-- grant cannot be spent from another session of the same admin.
--
-- The sudo_sessions, google_reauth_challenges, passkey and
-- passkey_stepup_challenges tables stay in place dormant (no code
-- reads or writes them except legacy-proof cleanup deletes); dropping
-- them is a later contract migration once rollback to 0043 is no
-- longer a consideration. This migration closes every open sudo row
-- and purges every unused legacy proof so nothing minted under the
-- old contract can be spent after the upgrade.

ALTER TABLE reauth_grants
  ADD COLUMN IF NOT EXISTS session_id text REFERENCES session(id) ON DELETE CASCADE;

-- Legacy proofs die here: unused grants have no session binding, and
-- provider/open_sudo grants belong to the retired contract. Used
-- password grants stay as history; they can never be spent again
-- (used_at) and carry no provider.
DELETE FROM reauth_grants WHERE used_at IS NULL;
DELETE FROM reauth_grants
 WHERE provider_id IS NOT NULL AND purpose <> 'link';
DELETE FROM reauth_grants WHERE action = 'open_sudo';
DELETE FROM google_reauth_challenges WHERE used_at IS NULL;
DELETE FROM passkey_stepup_challenges WHERE used_at IS NULL;

-- Close every still-open sudo elevation. 'retired' joins the reason
-- list so the audit trail says why; the API no longer opens sudo.
ALTER TABLE sudo_sessions
  DROP CONSTRAINT IF EXISTS sudo_sessions_closed_reason_check;
ALTER TABLE sudo_sessions
  ADD CONSTRAINT sudo_sessions_closed_reason_check CHECK (
    closed_reason IS NULL OR closed_reason IN (
      'explicit', 'expired', 'replaced', 'logout', 'password_change',
      'password_reset', 'role_revoked', 'session_revocation',
      'account_disabled', 'account_trashed', 'retired'
    )
  );
UPDATE sudo_sessions
   SET closed_at = now(), closed_reason = 'retired'
 WHERE closed_at IS NULL;

-- Bound actions: open_sudo is gone, revoke_sessions joins (admin
-- session revocation was the last unbound admin grant). create_user
-- also covers creating/resending an admin invitation.
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_action_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_action_check
  CHECK (action IS NULL OR action IN (
    'delete_user', 'delete_admin_user', 'permanent_delete_user',
    'restore_user', 'revoke_role', 'create_user', 'reset_password',
    'disable_user', 'enable_user', 'change_email', 'revoke_sessions'
  ));

-- A provider-bound grant exists only to link that provider; every
-- other purpose is password-minted and provider-free. The API
-- enforces this on mint and consume; the constraint is the backstop.
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_provider_purpose_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_provider_purpose_check
  CHECK (
    (purpose = 'link' AND provider_id IS NOT NULL)
    OR (purpose <> 'link' AND provider_id IS NULL)
  );

CREATE INDEX IF NOT EXISTS reauth_grants_session_idx
  ON reauth_grants(session_id) WHERE used_at IS NULL;

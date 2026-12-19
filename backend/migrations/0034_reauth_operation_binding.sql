-- 0034: bind reauth grants to the operation they were confirmed for
-- (Instinct new #1; disable/enable binding added in integration). A Google (or password) confirmation started for
-- deleting one user mints a grant that only that delete can consume;
-- it cannot be replayed for another user or another admin action.
-- NULL action/subject_id keeps legacy generic grants readable; the API
-- only accepts those where no operation binding is expected.

ALTER TABLE google_reauth_challenges
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS subject_id text;
ALTER TABLE reauth_grants
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS subject_id text;

ALTER TABLE google_reauth_challenges
  DROP CONSTRAINT IF EXISTS google_reauth_challenges_action_check;
ALTER TABLE google_reauth_challenges
  ADD CONSTRAINT google_reauth_challenges_action_check
  CHECK (action IS NULL OR action IN ('delete_user', 'revoke_role', 'create_user', 'reset_password', 'disable_user', 'enable_user'));
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_action_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_action_check
  CHECK (action IS NULL OR action IN ('delete_user', 'revoke_role', 'create_user', 'reset_password', 'disable_user', 'enable_user'));

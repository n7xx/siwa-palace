-- 0036: verified account email change (Instinct #68).
--
-- Edit-profile email changes never write "user".email directly: an
-- admin (any team account) or a staff member (their own account only)
-- requests the change behind a reauth grant bound to
-- action='change_email' + the target subject, and the address only
-- becomes the account email (email_verified=true) after the NEW
-- mailbox proves ownership by presenting the single-use token.
-- Only the token hash is stored; the raw token exists solely in the
-- verification email sent directly through the provider, never in
-- the email outbox or the audit log. Username-only team accounts
-- have no mailbox to change and are refused by the API, so their
-- reserved .invalid identifier can never be replaced through here.
--
-- Reauth binding: 'change_email' joins the operation-bound actions.
-- An admin mints purpose='admin' grants; a staff member changing
-- their own email mints purpose='sensitive' (password) or a Google
-- challenge with the same purpose, so the Google challenge purpose
-- check widens from 'admin' to ('admin', 'sensitive'). The API only
-- accepts a sensitive grant/challenge for change_email on oneself.

ALTER TABLE google_reauth_challenges
  DROP CONSTRAINT IF EXISTS google_reauth_challenges_action_check;
ALTER TABLE google_reauth_challenges
  ADD CONSTRAINT google_reauth_challenges_action_check
  CHECK (action IS NULL OR action IN ('delete_user', 'revoke_role', 'create_user', 'reset_password', 'disable_user', 'enable_user', 'change_email'));
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_action_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_action_check
  CHECK (action IS NULL OR action IN ('delete_user', 'revoke_role', 'create_user', 'reset_password', 'disable_user', 'enable_user', 'change_email'));

ALTER TABLE google_reauth_challenges
  DROP CONSTRAINT IF EXISTS google_reauth_challenges_purpose_check;
ALTER TABLE google_reauth_challenges
  ADD CONSTRAINT google_reauth_challenges_purpose_check
  CHECK (purpose IN ('admin', 'sensitive'));

CREATE TABLE IF NOT EXISTS email_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  requested_by text REFERENCES "user"(id) ON DELETE SET NULL,
  previous_email text NOT NULL CHECK (char_length(previous_email) BETWEEN 3 AND 254),
  new_email text NOT NULL CHECK (
    new_email = lower(new_email)
    AND char_length(new_email) BETWEEN 3 AND 254
    AND new_email NOT LIKE '%.invalid'
  ),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'superseded', 'expired', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  confirmed_at timestamptz
);
-- One live request per account: a newer request supersedes the old
-- one in the same transaction, so an older link can never apply.
CREATE UNIQUE INDEX IF NOT EXISTS email_change_requests_one_pending_user
  ON email_change_requests (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS email_change_requests_user_idx
  ON email_change_requests (user_id, created_at DESC);
REVOKE ALL ON email_change_requests FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON email_change_requests TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON email_change_requests TO siwa_backup;
  END IF;
END $$;

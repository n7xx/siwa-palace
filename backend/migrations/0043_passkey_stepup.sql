-- 0043: admin passkey step-up.
--
-- `passkey` is the credential table of the official Better Auth passkey
-- plugin (@better-auth/passkey 1.7.30, matching better-auth 1.7.30).
-- Registration runs through the plugin server API behind our own
-- admin-only audited routes; the plugin's sign-in endpoints stay
-- unreachable (not in the backend or proxy allowlists), so a passkey
-- can never mint a session here. It only proves step-up identity.
--
-- `passkey_stepup_challenges` binds one WebAuthn assertion challenge to
-- exactly one admin, one session and one purpose/action/subject. The
-- challenge value itself is sent to the browser in the ceremony
-- options, so it is not a bearer secret; single use is enforced by
-- used_at under a row lock, and expiry is two minutes. A verified
-- assertion mints the existing hashed single-use reauth grant
-- (provider_id 'passkey'), so every consumer keeps using
-- consumeReauthGrant unchanged. There is one contract for every
-- proof (password, Google, passkey): purpose 'admin' plus the bound
-- action. Opening Sudo Mode (0042) is action 'open_sudo' with no
-- subject, and deleting another admin is 'delete_admin_user' bound
-- to that admin; no separate sudo purpose exists.

CREATE TABLE passkey (
  id text PRIMARY KEY,
  name text,
  public_key text NOT NULL,
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  device_type text NOT NULL,
  backed_up boolean NOT NULL DEFAULT false,
  transports text,
  created_at timestamptz,
  aaguid text
);
CREATE INDEX passkey_user_id_idx ON passkey (user_id);

CREATE TABLE passkey_stepup_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  session_id text NOT NULL,
  purpose text NOT NULL CHECK (purpose = 'admin'),
  action text NOT NULL CHECK (
    action IN (
      'delete_user', 'delete_admin_user', 'permanent_delete_user',
      'restore_user', 'open_sudo', 'revoke_role', 'create_user',
      'reset_password', 'disable_user', 'enable_user', 'change_email'
    )
  ),
  subject_id text,
  challenge text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (
    (action IN ('create_user', 'open_sudo') AND subject_id IS NULL)
    OR (action NOT IN ('create_user', 'open_sudo') AND subject_id IS NOT NULL)
  )
);
CREATE INDEX passkey_stepup_challenges_user_idx
  ON passkey_stepup_challenges (user_id, expires_at);

-- The reauth_grants action check must stay the union of every bound
-- action (0034/0036 plus the 0042 sudo/trash actions); a passkey
-- grant carries the same action a password/Google grant would, so
-- this restates the full list instead of narrowing it.
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_action_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_action_check
  CHECK (
    action IS NULL OR action IN (
      'delete_user', 'delete_admin_user', 'permanent_delete_user',
      'restore_user', 'open_sudo', 'revoke_role', 'create_user',
      'reset_password', 'disable_user', 'enable_user', 'change_email'
    )
  );

-- Sudo Mode (0042) can now be opened with a passkey proof as well as
-- a password or Google proof; record which one actually opened it.
ALTER TABLE sudo_sessions
  DROP CONSTRAINT IF EXISTS sudo_sessions_auth_method_check;
ALTER TABLE sudo_sessions
  ADD CONSTRAINT sudo_sessions_auth_method_check
  CHECK (auth_method IN ('password', 'google', 'passkey'));

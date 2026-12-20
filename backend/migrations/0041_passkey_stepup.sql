-- 0041: admin passkey step-up.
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
-- consumeReauthGrant unchanged. purpose 'sudo' + action 'sudo_open'
-- is the Sudo Mode integration point.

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
  purpose text NOT NULL CHECK (purpose IN ('admin', 'sudo')),
  action text NOT NULL CHECK (
    action IN (
      'delete_user', 'revoke_role', 'create_user', 'reset_password',
      'disable_user', 'enable_user', 'change_email', 'sudo_open'
    )
  ),
  subject_id text,
  challenge text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (
    (purpose = 'sudo' AND action = 'sudo_open' AND subject_id IS NULL)
    OR (purpose = 'admin' AND action <> 'sudo_open')
  ),
  CHECK (
    (action = 'create_user' AND subject_id IS NULL)
    OR (action <> 'create_user' AND (action = 'sudo_open' OR subject_id IS NOT NULL))
  )
);
CREATE INDEX passkey_stepup_challenges_user_idx
  ON passkey_stepup_challenges (user_id, expires_at);

-- The grant a sudo step-up mints carries action 'sudo_open'; widen the
-- operation-binding check (0034/0037) to admit exactly that one value.
ALTER TABLE reauth_grants
  DROP CONSTRAINT IF EXISTS reauth_grants_action_check;
ALTER TABLE reauth_grants
  ADD CONSTRAINT reauth_grants_action_check
  CHECK (
    action IS NULL OR action IN (
      'delete_user', 'revoke_role', 'create_user', 'reset_password',
      'disable_user', 'enable_user', 'change_email', 'sudo_open'
    )
  );

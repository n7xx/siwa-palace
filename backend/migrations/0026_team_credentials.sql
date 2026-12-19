-- 0026: admin-created team credentials (username or email + password).
--
-- This table is deliberately separate from "user".email_verified: an admin
-- provisioning a dashboard account proves the account was created for the
-- team, it does NOT prove ownership of an external email address. Email
-- accounts therefore keep email_verified=false until the mailbox owner
-- completes the normal verification flow, while dashboard authorization
-- accepts (verified email OR an admin-created team credential) + role.
-- Username accounts use a reserved .invalid address in "user".email only
-- because Better Auth requires an email-shaped unique identifier; that
-- address is never mailed, never linkable, and never shown as a contact.
CREATE TABLE IF NOT EXISTS team_credentials (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  credential_kind text NOT NULL CHECK (credential_kind IN ('username', 'email')),
  username text UNIQUE CHECK (
    username IS NULL
    OR username ~ '^[a-z][a-z0-9._-]{2,31}$'
  ),
  must_change_password boolean NOT NULL DEFAULT true,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (credential_kind = 'username' AND username IS NOT NULL)
    OR (credential_kind = 'email' AND username IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS team_credentials_username_idx
  ON team_credentials (username)
  WHERE username IS NOT NULL;
REVOKE ALL ON team_credentials FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON team_credentials TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON team_credentials TO siwa_backup;
  END IF;
END $$;

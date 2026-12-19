ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS job_title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS google_reauth_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (purpose = 'admin'),
  provider_id text NOT NULL CHECK (provider_id = 'google'),
  session_id_at_start text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS google_reauth_challenges_user_idx
  ON google_reauth_challenges (user_id, expires_at DESC);
REVOKE ALL ON google_reauth_challenges FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON google_reauth_challenges TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON google_reauth_challenges TO siwa_backup;
  END IF;
END $$;

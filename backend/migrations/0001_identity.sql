-- 0001: identity, roles, invitations, reauth grants, audit, rate limits.
-- Better Auth owns "user"/session/account/verification; roles live only in
-- user_roles and are never taken from provider claims (U03/U04/U06/U07).
-- No RLS/auth.uid(): authorization is enforced in the backend (default deny).
-- The application DB role must be the only role with access to these tables;
-- role separation (app vs migration vs backup) is a staging gate (U15).

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE session (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX session_user_idx ON session(user_id);
CREATE INDEX session_expires_idx ON session(expires_at);

CREATE TABLE account (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id),
  UNIQUE (user_id, provider_id)
);

CREATE TABLE verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_identifier_idx ON verification(identifier);

CREATE TABLE user_roles (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'staff')),
  granted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);
CREATE INDEX user_roles_role_idx ON user_roles(role);

-- Last-admin protection carried over from the previous schema's guard trigger.
CREATE OR REPLACE FUNCTION guard_last_admin() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.role = 'admin'
     AND (SELECT count(*) FROM user_roles WHERE role = 'admin') <= 1 THEN
    RAISE EXCEPTION 'last_admin' USING HINT = 'At least one admin must remain.';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER user_roles_guard_last_admin
  BEFORE DELETE ON user_roles FOR EACH ROW EXECUTE FUNCTION guard_last_admin();

CREATE TABLE profiles (
  id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 254),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  country text NOT NULL DEFAULT '' CHECK (char_length(country) <= 80),
  avatar_url text NOT NULL DEFAULT '' CHECK (char_length(avatar_url) <= 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One-time first-admin bootstrap (U06). The row is seeded by the operator with
-- the SHA-256 of a token generated outside chat/Git; empty table = disabled.
CREATE TABLE bootstrap_state (
  id integer PRIMARY KEY CHECK (id = 1),
  status text NOT NULL CHECK (status IN ('unclaimed', 'claimed')),
  token_hash text NOT NULL,
  claimed_by text REFERENCES "user"(id) ON DELETE SET NULL,
  idempotency_key_hash text,
  claimed_at timestamptz
);

-- Hashed single-use invitations (U06). Staff/admin only; guests need no role row.
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  role text NOT NULL CHECK (role IN ('admin', 'staff')),
  token_hash text NOT NULL UNIQUE,
  invited_by text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  intended_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired', 'superseded', 'suspended')),
  expires_at timestamptz NOT NULL,
  accepted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  reissued_from uuid REFERENCES invitations(id) ON DELETE SET NULL,
  approved_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitations_one_pending_email_role
  ON invitations(email, role) WHERE status IN ('pending', 'suspended');

-- Hashed single-use reauthentication grants (U03/U04), optionally provider-bound.
CREATE TABLE reauth_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (char_length(purpose) BETWEEN 1 AND 64),
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX reauth_grants_user_idx ON reauth_grants(user_id, purpose);

CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text,
  action text NOT NULL,
  subject_id text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_actor_idx ON audit_events(actor_id, created_at);
CREATE INDEX audit_events_action_idx ON audit_events(action, created_at);

-- Shared fixed-window rate-limit store with hashed keys (U09 direction).
CREATE TABLE rate_limits (
  bucket_key text PRIMARY KEY,
  count integer NOT NULL,
  window_started_at timestamptz NOT NULL
);

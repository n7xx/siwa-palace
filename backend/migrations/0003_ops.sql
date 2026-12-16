-- 0003: contact inbox, notification settings, email outbox, captcha tokens,
-- and storage metadata. Workers/providers are NOT wired yet (U10/U12 gates):
-- these tables only preserve the data model so integration can build on it.

CREATE TABLE contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 120),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived')),
  client_request_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_messages_status_idx ON contact_messages(status, created_at);

CREATE TABLE notification_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  send_request_received boolean NOT NULL DEFAULT true,
  send_confirmed boolean NOT NULL DEFAULT true,
  send_rejected boolean NOT NULL DEFAULT true,
  send_cancelled boolean NOT NULL DEFAULT true,
  send_dates_changed boolean NOT NULL DEFAULT true,
  sender_name text NOT NULL DEFAULT 'Siwa Palace' CHECK (char_length(sender_name) BETWEEN 1 AND 80),
  reply_to text NOT NULL DEFAULT '' CHECK (char_length(reply_to) <= 254),
  staff_alert_email text NOT NULL DEFAULT '' CHECK (char_length(staff_alert_email) <= 254),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO notification_settings (id) VALUES (true);

-- Transactional outbox (U12). kind is free text so auth mail can share the
-- queue later; payload must never contain raw passwords. Auth tokens are
-- delivered by the mailer callback, not persisted here, until the email
-- provider integration decides otherwise.
CREATE TABLE email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id text REFERENCES reservations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 64),
  dedupe_key text NOT NULL UNIQUE,
  to_email text NOT NULL CHECK (char_length(to_email) <= 254),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text NOT NULL DEFAULT '',
  provider_message_id text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX email_outbox_due_idx ON email_outbox(status, next_attempt_at);

-- Single-use captcha token hashes (fail-closed verification stays in the API).
CREATE TABLE used_captcha_tokens (
  token_hash text PRIMARY KEY,
  used_at timestamptz NOT NULL DEFAULT now()
);

-- Storage metadata only (U10): binaries live behind a StorageBackend that is
-- not implemented in this phase. No public bucket semantics.
CREATE TABLE storage_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL CHECK (bucket IN ('site-media')),
  object_key text NOT NULL CHECK (char_length(object_key) BETWEEN 1 AND 512),
  content_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256 text,
  uploaded_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket, object_key)
);

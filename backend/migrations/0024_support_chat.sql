-- Text-only support chat between one verified customer account and the
-- staff/admin team. One durable conversation per customer keeps the client
-- surface free of conversation ids (no IDOR surface); staff address the
-- conversation by id from the dashboard inbox. Read state is per user, so
-- one staff member reading a thread never clears another member's unread.
CREATE TABLE support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_user_id text NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  last_message_at timestamptz,
  last_message_seq bigint NOT NULL DEFAULT 0 CHECK (last_message_seq >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_conversations_inbox_idx
  ON support_conversations (status, last_message_at DESC NULLS LAST, created_at DESC);

CREATE TABLE support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  conversation_id uuid NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  sender_user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('customer', 'staff')),
  -- Text only: no attachment columns exist, and the API schema is strict.
  body text NOT NULL CHECK (
    char_length(body) BETWEEN 1 AND 2000
    AND body = btrim(body)
  ),
  client_request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_messages_conversation_seq_idx
  ON support_messages (conversation_id, seq DESC);
-- Idempotent sends: a retried request from the same sender replays the
-- original row instead of duplicating the message.
CREATE UNIQUE INDEX support_messages_client_request_idx
  ON support_messages (sender_user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE TABLE support_conversation_reads (
  conversation_id uuid NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  last_read_seq bigint NOT NULL DEFAULT 0 CHECK (last_read_seq >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

REVOKE ALL ON support_conversations, support_messages, support_conversation_reads FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON support_conversations, support_messages, support_conversation_reads TO siwa_runtime;
    GRANT USAGE, SELECT ON SEQUENCE support_messages_seq_seq TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT
      ON support_conversations, support_messages, support_conversation_reads TO siwa_backup;
    GRANT SELECT ON SEQUENCE support_messages_seq_seq TO siwa_backup;
  END IF;
END $$;

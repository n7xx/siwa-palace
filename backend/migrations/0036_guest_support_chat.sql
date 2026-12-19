-- Guest support conversations are owned by a random bearer token whose
-- SHA-256 hash is stored here; name/email are optional contact details.
ALTER TABLE support_conversations ALTER COLUMN customer_user_id DROP NOT NULL;
ALTER TABLE support_conversations
  ADD COLUMN guest_token_hash text,
  ADD COLUMN guest_name text,
  ADD COLUMN guest_email text,
  ADD CONSTRAINT support_conversations_one_owner CHECK (
    (customer_user_id IS NOT NULL AND guest_token_hash IS NULL)
    OR (customer_user_id IS NULL AND guest_token_hash IS NOT NULL)
  ),
  ADD CONSTRAINT support_conversations_guest_name_bound CHECK (
    guest_name IS NULL OR char_length(guest_name) BETWEEN 1 AND 100
  ),
  ADD CONSTRAINT support_conversations_guest_email_bound CHECK (
    guest_email IS NULL OR char_length(guest_email) BETWEEN 3 AND 254
  );
CREATE UNIQUE INDEX support_conversations_guest_token_idx
  ON support_conversations (guest_token_hash) WHERE guest_token_hash IS NOT NULL;
ALTER TABLE support_messages ALTER COLUMN sender_user_id DROP NOT NULL;
ALTER TABLE support_messages ADD CONSTRAINT support_messages_staff_sender CHECK (
  sender_role = 'customer' OR sender_user_id IS NOT NULL
);
CREATE UNIQUE INDEX support_messages_guest_client_request_idx
  ON support_messages (conversation_id, client_request_id)
  WHERE sender_user_id IS NULL AND client_request_id IS NOT NULL;
ALTER TABLE support_conversations
  ADD COLUMN guest_last_read_seq bigint NOT NULL DEFAULT 0 CHECK (guest_last_read_seq >= 0);

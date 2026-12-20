-- Soft-delete support conversations: staff can remove a thread from every
-- inbox/customer/guest surface without destroying the audit-retained record.
-- Guest bearer access and optional guest contact details are scrubbed at
-- delete time in the API transaction.
ALTER TABLE support_conversations
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  ADD CONSTRAINT support_conversations_deleted_pair CHECK (
    (deleted_at IS NULL AND deleted_by IS NULL)
    OR deleted_at IS NOT NULL
  );

ALTER TABLE support_conversations
  DROP CONSTRAINT support_conversations_customer_user_id_key;
CREATE UNIQUE INDEX support_conversations_active_customer_idx
  ON support_conversations (customer_user_id)
  WHERE customer_user_id IS NOT NULL AND deleted_at IS NULL;

DROP INDEX support_conversations_guest_token_idx;
CREATE UNIQUE INDEX support_conversations_guest_token_idx
  ON support_conversations (guest_token_hash)
  WHERE guest_token_hash IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX support_conversations_active_inbox_idx
  ON support_conversations (status, last_message_at DESC NULLS LAST, created_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE support_conversations
  DROP CONSTRAINT support_conversations_one_owner,
  ADD CONSTRAINT support_conversations_one_owner CHECK (
    (customer_user_id IS NOT NULL AND guest_token_hash IS NULL)
    OR (customer_user_id IS NULL AND guest_token_hash IS NOT NULL)
    OR (
      customer_user_id IS NULL
      AND guest_token_hash IS NULL
      AND deleted_at IS NOT NULL
    )
  );

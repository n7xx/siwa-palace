-- Durable history of staff replies to contact-form messages. PR 492 sent
-- each reply to the guest account chat and the no-reply email, but the
-- dashboard only showed a "replied" badge: the exact text lived in the
-- email outbox payload, which is a delivery queue, not a thread record.
-- This table is the thread record the admin messages page renders, and
-- the backfill below recovers replies already sent before it existed.
CREATE TABLE IF NOT EXISTS contact_message_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_message_id uuid NOT NULL REFERENCES contact_messages(id) ON DELETE CASCADE,
  sender_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  sender_name text NOT NULL DEFAULT '',
  body text NOT NULL CHECK (
    char_length(body) BETWEEN 1 AND 2000
    AND body = btrim(body)
  ),
  account_linked boolean NOT NULL DEFAULT false,
  email_outbox_id uuid REFERENCES email_outbox(id) ON DELETE SET NULL,
  client_request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_message_replies_thread_idx
  ON contact_message_replies (contact_message_id, created_at, id);

-- One reply row per idempotent send, mirroring the email dedupe key.
CREATE UNIQUE INDEX IF NOT EXISTS contact_message_replies_client_request_idx
  ON contact_message_replies (client_request_id)
  WHERE client_request_id IS NOT NULL;

-- Backfill replies sent before this table existed from their email
-- outbox rows, recovering the sender from the audit event that recorded
-- the send. Only rows whose contact message still exists and whose
-- stored reply text is intact are recovered.
INSERT INTO contact_message_replies (
  contact_message_id, sender_user_id, sender_name, body,
  account_linked, email_outbox_id, client_request_id, created_at
)
SELECT
  cm.id,
  sender.id,
  COALESCE(sender.name, ''),
  btrim(e.payload->>'reply_body'),
  COALESCE((e.payload->>'account_linked')::boolean, false),
  e.id,
  CASE
    WHEN e.dedupe_key ~ '^contact_message_reply:[0-9a-fA-F-]{36}$'
      THEN substring(e.dedupe_key FROM 23)::uuid
    ELSE NULL
  END,
  e.created_at
FROM email_outbox e
JOIN contact_messages cm
  ON cm.id::text = e.payload->>'contact_message_id'
LEFT JOIN LATERAL (
  SELECT actor_id FROM audit_events a
  WHERE a.action = 'contact_message.replied'
    AND a.subject_id = cm.id::text
    AND a.detail->>'emailOutboxId' = e.id::text
  ORDER BY a.id ASC
  LIMIT 1
) a ON true
LEFT JOIN "user" sender ON sender.id = a.actor_id
WHERE e.kind = 'contact_message_reply'
  AND char_length(btrim(COALESCE(e.payload->>'reply_body', ''))) BETWEEN 1 AND 2000
ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING;

REVOKE ALL ON contact_message_replies FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON contact_message_replies TO siwa_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siwa_backup') THEN
    GRANT SELECT ON contact_message_replies TO siwa_backup;
  END IF;
END $$;

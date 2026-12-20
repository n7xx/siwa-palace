-- 0050: nationality in support chat guest details.
ALTER TABLE support_conversations
  ADD COLUMN IF NOT EXISTS guest_nationality text,
  ADD CONSTRAINT support_conversations_guest_nationality_bound CHECK (
    guest_nationality IS NULL OR char_length(guest_nationality) BETWEEN 1 AND 80
  );

-- 0049: guest nationality in contact details.
ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS guest_nationality text NOT NULL DEFAULT '',
  ADD CONSTRAINT reservations_guest_nationality_check
    CHECK (char_length(guest_nationality) <= 80);

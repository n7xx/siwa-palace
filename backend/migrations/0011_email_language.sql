ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_language text NOT NULL DEFAULT 'en';
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS guest_language text NOT NULL DEFAULT 'en';

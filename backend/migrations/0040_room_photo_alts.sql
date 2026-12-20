-- Alt text stays parallel to physical_rooms.photos (same index/order).
ALTER TABLE physical_rooms
  ADD COLUMN photo_alts text[] NOT NULL DEFAULT '{}';

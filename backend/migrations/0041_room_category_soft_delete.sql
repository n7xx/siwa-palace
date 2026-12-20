-- Empty archived room categories can be deleted from the dashboard archive.
-- When historical reservations, holds, rate plans or closures still point at
-- the category, the row is soft-deleted instead of hard-deleted: it leaves
-- every dashboard/public surface, while those historical references and the
-- audit trail stay intact. Categories with physical rooms are never deleted.
ALTER TABLE room_categories
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  ADD CONSTRAINT room_categories_deleted_pair CHECK (
    (deleted_at IS NULL AND deleted_by IS NULL)
    OR deleted_at IS NOT NULL
  ),
  ADD CONSTRAINT room_categories_deleted_archived CHECK (
    deleted_at IS NULL OR (archived = true AND active = false)
  );

CREATE INDEX room_categories_visible_idx
  ON room_categories (sort_order, id)
  WHERE deleted_at IS NULL;

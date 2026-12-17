-- 0010: exact-ordering indexes for the contact-message queue and the
-- admin users list (Gate C database audit, docs/database-review.md).
--
-- The staff contact queue (routes/admin.ts) orders by
-- created_at DESC, id DESC, optionally filtered by one status. The 0007
-- index contact_messages_created_idx is (created_at DESC, id ASC): a
-- btree cannot produce (DESC, DESC) order from (DESC, ASC), so every
-- page paid an incremental sort, and contact_messages_status_idx
-- (status, created_at ASC) only presorted the filtered shape. The two
-- indexes below provide both shapes exactly; the superseded pair is
-- dropped so write cost does not grow. The dashboard new-message count
-- (status = 'new') is served by the status-led index.
--
-- The admin users list (routes/admin-crud.ts) orders by
-- u.created_at DESC, u.id with LIMIT/OFFSET and had no index at all:
-- a sequential scan plus sort of "user" on every page, growing with
-- every registered guest. user_created_idx provides the ordering; the
-- LEFT JOIN to user_roles is then a per-row lookup on its primary key.
--
-- Same note as 0007/0009: plain CREATE INDEX inside the migration
-- transaction is fine at pre-production sizes; on a grown production
-- table use CREATE INDEX CONCURRENTLY in a separately reviewed
-- operator step instead. DROP INDEX takes a brief lock; both dropped
-- indexes are redundant the moment their replacements exist in this
-- same transaction.

CREATE INDEX contact_messages_queue_idx
  ON contact_messages (created_at DESC, id DESC);
CREATE INDEX contact_messages_status_queue_idx
  ON contact_messages (status, created_at DESC, id DESC);
DROP INDEX contact_messages_created_idx;
DROP INDEX contact_messages_status_idx;

CREATE INDEX user_created_idx ON "user" (created_at DESC, id);

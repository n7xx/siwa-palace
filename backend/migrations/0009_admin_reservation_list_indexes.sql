-- 0009: indexes for the staff reservation queue ordering.
--
-- Review basis (docs/database-review.md, 2026-12-17 follow-up): the staff
-- list in routes/admin.ts runs exactly two shapes, both ordered
-- check_in DESC, created_at DESC, id DESC with LIMIT/OFFSET pagination:
-- unfiltered, and filtered by a single status. No existing index provides
-- that ordering: reservations_status_idx (status, check_in) only presorts
-- check_in, so the filtered shape still needs an incremental sort over the
-- whole status set, and the unfiltered shape seq-scans and sorts the whole
-- table on every page (verified with EXPLAIN on PostgreSQL 18 seeded with
-- 60,000 reservations; after these indexes both shapes are a plain index
-- scan with no sort node). Reservations are the one table that grows
-- without bound in normal operation, so this is the list that degrades
-- first. Write volume is hotel-scale (a handful of bookings a day), so two
-- narrow ordering indexes cost far less than the per-page sort they remove.
--
-- Same note as 0007: plain CREATE INDEX inside the migration transaction is
-- fine at pre-production sizes; on a grown production table use
-- CREATE INDEX CONCURRENTLY in a separately reviewed operator step instead.

CREATE INDEX reservations_admin_list_idx
  ON reservations (check_in DESC, created_at DESC, id DESC);
CREATE INDEX reservations_status_admin_list_idx
  ON reservations (status, check_in DESC, created_at DESC, id DESC);

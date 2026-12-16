-- 0007: indexes for the query shapes the API actually runs.
--
-- Review basis (docs/database-review.md): every list/projection query was
-- matched against existing indexes. These cover the public projections
-- (published/visible/active + sort order), staff/admin queues and lists
-- (created_at descending pages), account reservations, outbox listing,
-- and cleanup sweeps (expired captcha tokens, stale rate-limit windows).
-- Tables are pre-production small, so plain CREATE INDEX inside the
-- migration transaction is fine; on a grown production table use
-- CREATE INDEX CONCURRENTLY in a separate operator step instead.

-- Public projections: status/visibility filter + sort_order ordering.
CREATE INDEX site_content_published_idx
  ON site_content (sort_order, key) WHERE status = 'published';
CREATE INDEX faqs_published_idx
  ON faqs (sort_order, id) WHERE status = 'published';
CREATE INDEX gallery_items_visible_idx
  ON gallery_items (sort_order, id) WHERE visible = true;
CREATE INDEX room_categories_active_idx
  ON room_categories (sort_order, id) WHERE active = true;
CREATE INDEX rate_plans_active_category_idx
  ON rate_plans (category_id, id) WHERE active = true;

-- Availability / inventory joins filter physical rooms by category and
-- active/in-service state.
CREATE INDEX physical_rooms_category_active_idx
  ON physical_rooms (category_id, status) WHERE active = true;

-- Account reservations page by guest + check-in; staff detail and the
-- double-booking exclusion look rooms up by date range.
CREATE INDEX reservations_guest_checkin_idx
  ON reservations (guest_user_id, check_in DESC, id)
  WHERE guest_user_id IS NOT NULL;
CREATE INDEX reservations_room_dates_idx
  ON reservations (room_id, check_in, check_out)
  WHERE room_id IS NOT NULL;

-- Admin/staff lists page newest-first; the existing indexes are keyed by
-- status/actor/reservation, not by the page ordering.
CREATE INDEX payments_created_idx ON payments (created_at DESC, id);
CREATE INDEX contact_messages_created_idx
  ON contact_messages (created_at DESC, id);
CREATE INDEX invitations_created_idx ON invitations (created_at DESC, id);
CREATE INDEX storage_objects_created_idx
  ON storage_objects (created_at DESC, id);
CREATE INDEX email_outbox_created_idx
  ON email_outbox (created_at DESC, id);
CREATE INDEX email_outbox_kind_status_idx
  ON email_outbox (kind, status, created_at DESC);

-- Identity lookups: live reauth grants and per-user sessions.
CREATE INDEX reauth_grants_live_idx
  ON reauth_grants (user_id, purpose, expires_at) WHERE used_at IS NULL;
CREATE INDEX session_user_expires_idx ON session (user_id, expires_at);

-- Cleanup sweeps delete by age; without these they seq-scan.
CREATE INDEX used_captcha_tokens_used_idx ON used_captcha_tokens (used_at);
CREATE INDEX rate_limits_window_idx ON rate_limits (window_started_at);
CREATE INDEX verification_expires_idx ON verification (expires_at);

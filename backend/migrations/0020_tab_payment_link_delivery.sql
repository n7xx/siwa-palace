-- Staff-visible delivery proof for Tab payment links.
-- Email delivery comes from the verified Resend webhook; account_seen_at is
-- set only by the verified reservation owner after the account UI renders it.
ALTER TABLE reservation_payment_links
  ADD COLUMN email_delivered_at timestamptz,
  ADD COLUMN email_delivery_failed_at timestamptz,
  ADD COLUMN account_seen_at timestamptz;

ALTER TABLE domain_events DROP CONSTRAINT domain_events_action_check;
ALTER TABLE domain_events ADD CONSTRAINT domain_events_action_check
  CHECK (action IN ('created', 'updated', 'deleted', 'changed', 'sent', 'delivered', 'seen', 'failed'));

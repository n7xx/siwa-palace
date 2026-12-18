-- Dashboard live invalidation for email log and audit history.
DROP TRIGGER IF EXISTS email_outbox_domain_event ON email_outbox;
CREATE TRIGGER email_outbox_domain_event
  AFTER INSERT OR UPDATE OR DELETE ON email_outbox
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'email_outbox');
DROP TRIGGER IF EXISTS audit_events_domain_event ON audit_events;
CREATE TRIGGER audit_events_domain_event
  AFTER INSERT ON audit_events
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'audit_events');

-- 0028: viewer role, a read-only dashboard role.
-- Viewer may read operational dashboard data (reservations, deposits,
-- inventory, payments, messages, support) and nothing else: every write
-- stays staff/admin, and administration stays admin-only. The backend
-- guards in identity.ts enforce this on every request; this migration
-- only widens the stored role vocabulary for user_roles and invitations.

ALTER TABLE user_roles DROP CONSTRAINT IF EXISTS user_roles_role_check;
ALTER TABLE user_roles
  ADD CONSTRAINT user_roles_role_check CHECK (role IN ('admin', 'staff', 'viewer'));

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_role_check;
ALTER TABLE invitations
  ADD CONSTRAINT invitations_role_check CHECK (role IN ('admin', 'staff', 'viewer'));

# Sudo Mode and user trash (backend contract)

Migration `0042_sudo_mode_user_trash.sql`. Numbering: `0041` was owned
by a parallel task when this branch was cut from `0040`, so this work
ships as `0042`. The migration runner refuses sequence gaps, so this
branch cannot migrate a real database until the parallel `0041` lands
first; if it does not, renumber this file to the next free slot before
merging and update the migration list assertion in
`backend/test/backend.test.ts`. Two branches must never ship different
files with the same prefix.

## Sudo Mode

Server-side elevation for exactly one scope, `user-management`, for a
fixed ten minutes, bound to the admin and the exact Better Auth
session that opened it. Another session for the same admin has no
sudo. Logout, session revocation, password change/reset, admin role
revocation, disable and trash all close it (audited); the row also
cascades away with its session as a backstop.

- `GET /api/admin/sudo/status` (admin)
  `{ active, scope, openedAt, expiresAt, remainingSeconds, ttlSeconds: 600, authMethod, methods: { password, google } }`.
  `?scope=` with anything but `user-management` is `400 invalid_sudo_scope`.
- `POST /api/admin/sudo/open` (admin) with `{ scope: "user-management" }`
  plus one fresh proof: an `x-reauth-grant` header bound to
  `action: "open_sudo"` (minted by `POST /api/reauth` with the local
  password, or by `POST /api/reauth/google/start` +
  `/complete` with `{ purpose: "admin", action: "open_sudo" }`), or the
  local password directly as `{ scope, password }` when the admin has
  one. Returns the status shape with `expiresAt` for the countdown.
  Re-opening with a fresh proof replaces the window; there is no
  extension without proof.
- `POST /api/admin/sudo/close` (admin) explicit lock, idempotent:
  `{ ok: true, active: false, scope, closed }`.

While sudo is active, these NON-admin operations need no per-operation
reauth: create viewer/staff (`POST /api/admin/users`), disable, enable,
revoke role, reset password, soft-delete (trash) and restore. Every
use is audited as `sudo.used` with the operation; open/close/expiry
are `sudo.opened` / `sudo.closed` (with `reason`).

Sudo never covers: creating an admin, or disable/enable/revoke-role/
reset-password/trash/restore of an account that holds the admin role,
or permanent deletion of anyone. Those always need a fresh
operation-bound grant (`create_user`, `disable_user`, `enable_user`,
`revoke_role`, `reset_password`, `delete_admin_user`, `restore_user`,
`permanent_delete_user`), even inside sudo. Trashing another admin in
particular requires `delete_admin_user` bound to that admin; a
non-admin `delete_user` grant cannot be spent on an admin. Outside
sudo, the previous per-operation grants keep working unchanged.
Self-trash and trashing/disabling/revoking the last usable (enabled,
non-trashed) admin are refused (`cannot_delete_self`,
`cannot_disable_self`, `last_admin` / `last_admin_protected`).

## User trash (30 days)

`DELETE /api/admin/users/:id` is now a soft delete. It disables the
account immediately, revokes every session and unused reauth proof,
revokes pending invitations/verification/email-change proofs, hides
the account from `GET /api/admin/users` and
`GET /api/admin/team-profiles`, and records `deleted_at`,
`deleted_by` and `purge_after` (deleted + 30 days). Response:
`{ ok, id, trashed: true, deletedAt, purgeAfter, revokedSessions }`.
Login is blocked on every path (email/password, Google, team
username) while trashed. Management actions on a trashed account
return `409 user_in_trash` (repeat delete: `409 user_already_in_trash`).

Email and username reuse is blocked for the whole trash window: the
rows and their unique identifiers still exist, team creation returns
`409 identifier_in_trash`, and inviting the trashed email returns
`409 user_in_trash`. Identifiers free only after permanent deletion
or purge; restore returns them to the same account.

- `GET /api/admin/users/trash` (admin): trashed accounts with
  `deleted_at`, `deleted_by`, `purge_after`, `roles`,
  `account_status: "trashed"` and `confirmation_identifier` (username
  for username accounts, email otherwise), plus `total`, `limit`,
  `offset`, `retentionDays: 30`. Listing first runs the bounded
  opportunistic purge of expired rows.
- `POST /api/admin/users/:id/restore`: within the window only
  (`410 trash_expired` after it, `409 not_in_trash` otherwise).
  Restores the exact pre-trash disabled state; revoked sessions and
  proofs are not resurrected. Non-admin restores may ride sudo or a
  `restore_user` grant; admin restores always need the grant.
- `DELETE /api/admin/users/:id/permanent` with
  `{ confirmation: "<confirmation_identifier>" }`: hard delete, only
  from trash (`409 permanent_delete_requires_trash` otherwise), always
  behind a fresh `permanent_delete_user` grant bound to the target
  plus the typed identifier (trimmed, case-insensitive;
  `400 invalid_confirmation` on mismatch, checked before the grant is
  spent). Sudo never substitutes.

Purge: accounts past `purge_after` are hard-deleted in bounded
batches by the maintenance tick (`trashUsersPurged` in its summary)
and opportunistically when an admin opens the trash list, each with
an `admin.user_purged` audit row (`trigger: maintenance |
opportunistic`). An admin account is skipped while no other usable
admin remains. Trash, restore, permanent delete and purge are all
audited (`admin.delete_user`, `admin.restore_user`,
`admin.permanent_delete_user`, `admin.user_purged`).

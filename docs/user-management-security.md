# Password-only reauth and user trash (backend contract)

Migrations, in order: `0042_sudo_mode_user_trash.sql` (trash),
`0043_passkey_stepup.sql` (historical), `0044_password_only_reauth.sql`
(retires Sudo Mode, Google reauth and passkey step-up by owner
decision). Google sign-in and Google account linking are unaffected.

## One internal password

Each admin (and staff member) has one internal password, used both
for email sign-in and for every sensitive confirmation. There is no
separate confirmation credential, no elevation window and no
provider-minted proof.

- `POST /api/me/set-password` sets that password for the first time.
  Body: `{ password }` (`newPassword` is accepted as an alias, plus
  an optional matching `confirmPassword`). Guards, all fail-closed:
  signed-in admin or staff (never viewer/guest, `403 staff_required`),
  verified email (`403 email_unverified`), a session created within
  the last five minutes (`403 session_not_fresh`, so a Google-only
  admin signs in fresh with Google, then sets the password), the
  team password policy (12-128, common/identifier passwords refused),
  and a rate limit. A temporary-password account is refused with
  `403 password_change_required` (it already has a password to
  change). An account that already has a password gets
  `409 password_already_set`. Success stores a Better Auth scrypt
  hash on the credential account row (`account_id = user_id`, no
  `team_credentials` row is created), revokes other sessions, deletes
  unused reauth proofs, closes any legacy sudo row, audits
  `auth.password_set` (no secret material) and returns
  `{ ok: true, revokedOtherSessions }`.
- `POST /api/me/change-password` is unchanged except it also deletes
  every unused reauth proof in the same transaction, so proofs minted
  under the old password cannot authorize anything under the new one.
- `POST /api/auth/unlink-account` with `providerId: "credential"` is
  refused for admin/staff (`403 credential_unlink_forbidden`, audited
  as `auth.credential_unlink_rejected`): the password must stay.
  Unlinking Google/Apple stays allowed.

## Reauth grants

`POST /api/reauth` verifies the internal password and mints a hashed,
single-use grant bound to the user, the exact session that minted it
(`reauth_grants.session_id`, migration 0044), the purpose, and for
admin actions one action + subject. Admin/link grants live 2
minutes, sensitive grants 5 minutes. A grant cannot be spent from
another session, after expiry, twice, or on a different
action/subject. Sensitive/admin grants are always provider-free
(`providerId` is accepted only for purpose `link`, the
account-linking grant consumed by the Better Auth account-create
hook); a legacy provider-bound row can never authorize a sensitive
operation, and the database constraint enforces the same rule.

Bound actions: `create_user` (subjectless; direct team creation of
any role, and creating or individually resending an admin
invitation), `delete_user`, `delete_admin_user`,
`permanent_delete_user`, `restore_user`, `revoke_role`,
`reset_password`, `disable_user`, `enable_user`, `revoke_sessions`
(all bound to the target), and `change_email` (admin purpose for an
admin actor, sensitive purpose pinned to self for staff).

Every sensitive user-management operation spends its own fresh bound
grant; there is no sudo shortcut for any target. That covers create
user (viewer/staff/admin), admin invitation create/resend, disable,
enable, revoke role, reset password, revoke sessions, trash,
restore, permanent delete and email change. Staff/viewer invitation
create/resend remains admin-session-only; the bulk
`resend-pending` skips admin invitations (reported as
`skippedAdmin`) so they are only ever re-issued individually behind
a grant. Self-trash and trashing/disabling/revoking the last usable
(enabled, non-trashed) admin are refused (`cannot_delete_self`,
`cannot_disable_self`, `last_admin` / `last_admin_protected`).

Retired endpoints answer 404 at both the proxy and the backend:
`/api/admin/sudo/status|open|close`, `/api/reauth/google/start|complete`,
`/api/me/passkeys*`, `/api/reauth/passkey/start|complete`. The
`sudo_sessions`, `google_reauth_challenges`, `passkey` and
`passkey_stepup_challenges` tables stay dormant for rollback;
migration 0044 closed every open sudo row (`closed_reason =
'retired'`) and purged unused legacy grants/challenges. Unused
proofs are also deleted on password set/change/reset, disable,
trash, admin role revocation, session revocation and email-change
confirmation.

## User trash (30 days)

`DELETE /api/admin/users/:id` is a soft delete. It disables the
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

- `GET /api/admin/users/trash` (admin): `{ items, total, limit,
offset, retentionDays: 30 }`; each item carries `deleted_at`,
  `deleted_by`, `deleted_by_name`, `purge_after`, `roles`,
  `account_status: "trashed"` and `confirmation_identifier` (username
  for username accounts, email otherwise). Listing first runs the
  bounded opportunistic purge of expired rows.
- `POST /api/admin/users/:id/restore`: within the window only
  (`410 trash_expired` after it, `409 not_in_trash` otherwise), behind
  a fresh `restore_user` grant bound to the target. Restores the
  exact pre-trash disabled state; revoked sessions and proofs are
  not resurrected.
- `DELETE /api/admin/users/:id/permanent` with
  `{ confirmation: "<confirmation_identifier>" }`: hard delete, only
  from trash (`409 permanent_delete_requires_trash` otherwise), always
  behind a fresh `permanent_delete_user` grant bound to the target
  plus the typed identifier (trimmed, case-insensitive;
  `400 invalid_confirmation` on mismatch, checked before the grant is
  spent).

Purge: accounts past `purge_after` are hard-deleted in bounded
batches by the maintenance tick (`trashUsersPurged` in its summary)
and opportunistically when an admin opens the trash list, each with
an `admin.user_purged` audit row (`trigger: maintenance |
opportunistic`). An admin account is skipped while no other usable
admin remains. Trash, restore, permanent delete and purge are all
audited (`admin.delete_user`, `admin.restore_user`,
`admin.permanent_delete_user`, `admin.user_purged`), with
`authorization: "reauth"` on grant-spending operations.

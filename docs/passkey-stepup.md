# Admin passkey step-up (retired)

Retired by owner decision in migration `0044_password_only_reauth.sql`,
together with Sudo Mode and Google reauth. Sensitive confirmations
now use each admin's own internal password only; see
`docs/user-management-security.md` for the current contract.

The passkey routes (`/api/me/passkeys*`,
`/api/reauth/passkey/start|complete`), the Better Auth passkey plugin
and its backend dependencies were removed, and the endpoints answer
404 at both the proxy and the backend. The `passkey` and
`passkey_stepup_challenges` tables from migration 0043 stay in the
database dormant for rollback; unused challenge rows were purged by
0044 and are deleted by proof cleanup. Dropping the dormant tables
is a later contract migration. Historical audit events
(`passkey.*`, `sudo.*`, `reauth.google_*`) remain readable.

# Team credentials and permission matrix

## Admin-created accounts

An admin can create a staff or admin account directly from
**Users & permissions** with exactly one identifier:

- username + password, or
- email + password.

Creation is admin-only, requires a fresh reauth grant (account password
or Google confirmation), is rate-limited, and writes the user, Better
Auth credential account, team credential, profile, role, and audit event
in one transaction. Passwords are hashed with Better Auth
(`hashPassword`, scrypt) and are never stored or audited in plain text.
Usernames are unique, lowercase-normalized, 3-32 characters, and reserved
names such as `admin`, `staff`, and `staging` are refused. An email that
already belongs to an account is refused; existing accounts are never
taken over or silently re-roled. Invitations remain the path for people
who already have an account.

The account can sign in to the dashboard immediately in staging and
production. By default the temporary password must be replaced at first
sign-in; until then every dashboard endpoint answers
`password_change_required`, and only the change-password endpoint is
available. An admin can reset a team account's temporary password from
its profile card; that revokes all of the account's sessions. Admins
cannot reset a customer's password.

## Email verification boundary

Provisioning never sets `email_verified`. An admin typing an address
does not prove mailbox ownership, so that flag stays false until the
mailbox owner completes the normal verification flow (a verification
email is sent on creation). Dashboard authorization accepts
**verified email OR an admin-created team credential**, plus a
staff/admin role. Everything that depends on mailbox ownership still
requires the verified flag alone: customer booking, invitation
acceptance, bootstrap claim, provider account linking, and
password-reset-as-verification. Username accounts store a reserved
`.invalid` address only because Better Auth requires an email-shaped
unique identifier; it is never mailed, never linkable, and never shown
as a contact email. Public sign-up cannot register a `.invalid`
address.

The staging-only dashboard shortcut is unchanged and remains available
only on staging.

## Permission matrix (server-enforced)

| Capability                                                         | Anonymous | Customer | Staff         | Admin             |
| ------------------------------------------------------------------ | --------- | -------- | ------------- | ----------------- |
| Public site, rooms, availability, contact form                     | yes       | yes      | yes           | yes               |
| Own profile and own reservations                                   | no        | yes      | yes           | yes               |
| Website booking (verified mailbox required)                        | no        | yes      | verified only | verified only     |
| Dashboard, reservations, messages, deposits                        | no        | no       | yes           | yes               |
| Support chat (own conversation / staff inbox)                      | no        | verified | inbox         | inbox             |
| Offline/manual booking, status, notes, assignee (team only)        | no        | no       | yes           | yes               |
| Customer-supplied guest details / reschedule apply                 | no        | no       | no            | yes               |
| Catalog reads (categories, rooms, rate plans)                      | no        | no       | yes           | yes               |
| Catalog, content, FAQ, gallery, settings writes                    | no        | no       | no            | yes               |
| Inventory blocks                                                   | no        | no       | yes           | yes               |
| Payments read, collect deposit balance, Tab link send              | no        | no       | yes           | yes               |
| Payments create/patch, Tab verify, Tab receipts                    | no        | no       | no            | yes               |
| Team directory read                                                | no        | no       | yes           | yes               |
| Own team profile (contact fields, photo, bio)                      | no        | no       | yes           | yes               |
| Job title / department, other people's profiles                    | no        | no       | no            | yes               |
| Users list, invitations, audit log, ops, email outbox              | no        | no       | no            | yes               |
| Create/reset team credentials, revoke roles/sessions, delete users | no        | no       | no            | yes, reauth-gated |
| Storage list/sign/delete, video upload                             | no        | no       | no            | yes               |
| Avatar image upload                                                | no        | no       | yes           | yes               |
| Exchange rates, translation proxy                                  | no        | no       | yes           | yes               |

Role revocation and forced-password-change state are re-read from the
database on every request (no cookie cache), so they take effect on the
next request, including live SSE streams.

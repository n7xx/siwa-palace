# Admin passkey step-up

Passkeys let an admin confirm a sensitive action with their device
instead of Google or a password. Google and password reauth remain
unchanged fallbacks; a passkey never signs anyone in and never mints
a session.

## Design

- Enrollment uses the official Better Auth passkey plugin
  (`@better-auth/passkey` 1.7.30, version-matched to `better-auth`
  1.7.30), configured in `backend/src/auth.ts` with RP ID and origin
  derived from `APP_ORIGIN`, attestation `none`, discoverable
  credentials preferred and user verification required. Registration
  also requires a fresh session (the plugin's sensitive + fresh
  session middleware), so an old hijacked session cannot enroll an
  attacker's passkey. Admins sign in again, then register within a
  few minutes from Account security.
- The plugin's own HTTP endpoints (`/api/auth/passkey/*`) are in
  neither the backend allowlist (`backend/src/app.ts`) nor the web
  proxy allowlist (`src/lib/api/proxy.server.ts`). Its authentication
  endpoint is a sign-in that creates a session and binds its
  challenge to no purpose or target, so it stays unreachable.
  Registration is reached only through the admin-only audited routes
  below, which call the plugin server API.
- Step-up assertions are verified server-side in
  `backend/src/routes/passkey.ts` with `@simplewebauthn/server` (the
  library the plugin wraps) against a challenge row
  (`passkey_stepup_challenges`, migration 0043) bound to one admin,
  one session and one purpose/action/subject. Challenges expire in
  2 minutes and burn on the first attempt by the bound admin and
  session, so replay and assertion guessing fail. Cross-user and
  cross-session attempts are refused without burning the challenge.
  The credential must belong to the calling admin, user verification
  is required, and the signature counter is stored after each use.
- A verified assertion mints the existing hashed single-use reauth
  grant with `provider_id = 'passkey'`, bound to the same
  action/subject a Google or password confirmation would bind.
  Existing consumers spend it through `consumeReauthGrant` unchanged
  (for example the delete-user route). Grants live 2 minutes.
- RP ID and origin come from `APP_ORIGIN` per environment
  (`backend/src/passkey.ts`): production `siwapalace.com` and staging
  `staging.siwapalace.com` are separate passkeys, and an assertion
  from one environment never verifies in the other. The `www` host
  is a different origin and is refused; use the canonical
  `APP_ORIGIN` host for ceremonies.
- Audit events `passkey.registered`, `passkey.register_failed`,
  `passkey.deleted`, `passkey.stepup_started`,
  `passkey.stepup_completed` and `passkey.stepup_failed` record the
  admin, purpose, action and subject. They never carry credential
  ids, public keys, challenges or assertion material. List responses
  never carry key material either.
- At most 10 passkeys per admin. Deleting one is own-only; another
  admin's passkey id answers 404 like a missing one. Disabling an
  account deletes its unused step-up challenges with its sessions
  and grants; deleting the user cascades credentials and challenges.

## API contract

All routes require an admin session and the trusted origin on
mutations, and are rate limited per admin.

| Route                                    | Body                                       | Success                                                                                                           |
| ---------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `GET /api/me/passkeys`                   | none                                       | `{ passkeys: [{ id, name, deviceType, backedUp, transports, createdAt, aaguid }], stepUpAvailable, maxPasskeys }` |
| `POST /api/me/passkeys/register/options` | `{}`                                       | `{ options }` WebAuthn creation options; sets the plugin challenge cookie                                         |
| `POST /api/me/passkeys/register/verify`  | `{ response, name? }`                      | `201 { passkey }`                                                                                                 |
| `DELETE /api/me/passkeys/:id`            | none                                       | `{ ok: true }`                                                                                                    |
| `POST /api/reauth/passkey/start`         | `{ purpose: "admin", action, subjectId? }` | `{ challengeId, options, expiresIn: 120, purpose, action, subjectId, providerId: "passkey" }`                     |
| `POST /api/reauth/passkey/complete`      | `{ challengeId, response }`                | `{ grant, expiresIn: 120, purpose, providerId: "passkey", action, subjectId }`                                    |

Admin actions are the existing bound reauth actions (`delete_user`,
`delete_admin_user`, `permanent_delete_user`, `restore_user`,
`open_sudo` without a subject, `revoke_role`, `create_user` without
a subject, `reset_password`, `disable_user`, `enable_user`,
`change_email`). One contract for every proof: purpose is always
`admin`; there is no sudo purpose. Errors are the usual
`{ error }` envelope: `admin_required`, `passkey_not_registered`
(409), `passkey_limit_reached` (409), `session_not_fresh`,
`passkey_registration_failed`, `invalid_reauth_binding`,
`passkey_stepup_failed`, `passkey_not_found`, `rate_limited`.

Frontend contracts live in `src/lib/api/contracts.ts`:
`apiListPasskeys`, `apiRegisterPasskey(name?)`, `apiDeletePasskey(id)`
and `apiPasskeyStepUp({ binding })`, which runs the browser ceremony through
`@simplewebauthn/browser` and returns the bound grant after checking
its action and subject match the request. Management UI is
`src/components/PasskeySettings.tsx` inside account security
(admins only); the users page delete panel offers passkey confirm
beside Google confirm.

## Sudo Mode integration

Opening Sudo Mode is an ordinary bound admin action: the step-up is
started with `{ purpose: "admin", action: "open_sudo" }` (no
subject), exactly like a password or Google confirmation, and mints
the same single-use grant. The frontend spends it once as the
`x-reauth-grant` header on `POST /api/admin/sudo/open`
(`apiOpenSudoModeWithPasskey` in `src/lib/api/user-management.ts`),
which binds the ten-minute window to the current session and records
`authMethod: "passkey"`. A grant minted for deleting a user, another
admin's grant and a replayed grant all fail there, and
`GET /api/admin/sudo/status` reports `methods.passkey` so the banner
only offers the passkey button when one is registered. Google and
password remain fallbacks beside it. Deleting another admin binds
`delete_admin_user` to that admin for password, Google and passkey
alike, even inside sudo; permanent deletion binds
`permanent_delete_user` plus the typed confirmation; restoring an
admin binds `restore_user`.

## Deploy notes

- Migrations apply in order: `0041_room_category_soft_delete.sql`,
  `0042_sudo_mode_user_trash.sql`, then `0043_passkey_stepup.sql`,
  which creates `passkey` and `passkey_stepup_challenges`, restates
  the full union of bound reauth actions on `reauth_grants`, and
  admits `passkey` as a `sudo_sessions` auth method. Additive; no
  backfill.
- No new environment variables. `APP_ORIGIN` already pins the RP ID
  and origin per environment and must stay the canonical https host.
- Verify on staging first with a real device: register (fresh
  sign-in), open Sudo Mode with the passkey, confirm a user deletion
  with the passkey, confirm the same grant cannot be spent twice,
  then delete the passkey and confirm Google fallback still works.

/**
 * The four account statuses shown in the dashboard Users section
 * (Instinct #62). Exactly one applies to every account, in this order:
 *
 * - disabled: an admin disabled the account (#61); login is refused and
 *   sessions are revoked, but all history is preserved.
 * - must_change_password: an admin-created team credential still carries
 *   its temporary password; the dashboard stays locked until it is
 *   replaced at first sign-in.
 * - unverified: a registered account whose email is not confirmed yet
 *   and which holds no admin-created team credential.
 * - active: the mailbox is verified, or the account is an admin-created
 *   team credential (username/email) that can sign in immediately.
 */
export const ACCOUNT_STATUSES = [
  "active",
  "disabled",
  "must_change_password",
  "unverified",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export interface AccountStatusInput {
  disabledAt: Date | string | null | undefined;
  mustChangePassword: boolean;
  emailVerified: boolean;
  hasTeamCredential: boolean;
}

export function deriveAccountStatus(input: AccountStatusInput): AccountStatus {
  if (input.disabledAt) return "disabled";
  if (input.mustChangePassword) return "must_change_password";
  if (input.emailVerified || input.hasTeamCredential) return "active";
  return "unverified";
}

export function isAccountStatus(value: unknown): value is AccountStatus {
  return typeof value === "string" && (ACCOUNT_STATUSES as readonly string[]).includes(value);
}

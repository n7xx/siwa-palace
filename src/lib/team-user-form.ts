/**
 * Pure rules for the dashboard Users form (Instinct #84-#86).
 *
 * Kept out of the route component so the identifier fallback, the
 * temporary-password policy and the field-error clearing can be unit
 * tested without rendering the page. The password rules mirror the
 * backend `teamPasswordIssue` in backend/src/routes/team-credentials.ts
 * (12-128 characters, not a common password, not the account
 * identifier) and add the strength floor the audit asked for: a weak
 * temporary password must not be saveable at all.
 */

/** Username accounts have no email; never render a blank identifier. */
export function teamProfileIdentifier(profile: {
  username?: string | null;
  email?: string | null;
}): string {
  const username = profile.username?.trim();
  if (username) return username;
  return profile.email?.trim() ?? "";
}

const COMMON_TEAM_PASSWORDS = new Set([
  "123456789012",
  "administrator",
  "changeme1234",
  "letmein12345",
  "password1234",
  "qwerty123456",
  "siwapalace123",
  "welcome12345",
]);

export type TeamPasswordStrength = "weak" | "fair" | "strong";

/**
 * Strength for the meter: length plus character-class variety.
 * Anything the backend would refuse, or a single-class password, is
 * weak. 16+ characters with 3+ classes (or 20+ with 2+) is strong.
 */
export function teamPasswordStrength(
  password: string,
  identifiers: Array<string | null | undefined> = [],
): TeamPasswordStrength {
  if (teamPasswordIssue(password, identifiers)) return "weak";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 2) return "weak";
  if ((password.length >= 16 && classes >= 3) || (password.length >= 20 && classes >= 2)) {
    return "strong";
  }
  return "fair";
}

/** Stable issue code mirroring the backend, or null when usable. */
export function teamPasswordIssue(
  password: string,
  identifiers: Array<string | null | undefined> = [],
): string | null {
  if (password.length < 12) return "password_too_short";
  if (password.length > 128) return "password_too_long";
  const lowered = password.toLowerCase();
  if (COMMON_TEAM_PASSWORDS.has(lowered)) return "password_too_common";
  for (const identifier of identifiers) {
    const value = identifier?.trim().toLowerCase();
    if (!value) continue;
    const local = value.split("@")[0] ?? value;
    if (lowered === value || lowered === local) return "password_matches_identifier";
  }
  return null;
}

/** A temporary password may be saved only when it is not weak. */
export function teamPasswordAcceptable(
  password: string,
  identifiers: Array<string | null | undefined> = [],
): boolean {
  return teamPasswordStrength(password, identifiers) !== "weak";
}

/**
 * Return a copy of the form errors with the given keys cleared.
 * Editing a field clears its own error (and any form-level copy of
 * the same refusal) so a stale "email already used" message cannot
 * survive the edit that fixes it.
 */
export function clearFieldErrors(
  errors: Record<string, string>,
  keys: readonly string[],
): Record<string, string> {
  if (!keys.some((key) => errors[key])) return errors;
  const next = { ...errors };
  for (const key of keys) delete next[key];
  return next;
}

// Navigation helpers used by the root auth provider on every page.
// Keep this module free of validation schemas: importing zod here would
// pull it into the initial bundle for every public visitor.
export const AUTH_RETURN_KEY = "siwapalace.auth.return";
export const LEGACY_MIN_PASSWORD_LENGTH = 8;
export const INDEPENDENT_MIN_PASSWORD_LENGTH = 12;
/** The independent backend (Better Auth) requires 12; the legacy path required 8. */
export function minPasswordLength(independentApi: boolean): number {
  return independentApi ? INDEPENDENT_MIN_PASSWORD_LENGTH : LEGACY_MIN_PASSWORD_LENGTH;
}
/**
 * The validated return target only when the caller actually supplied one.
 * Absent or invalid input stays undefined so post-sign-in defaults can
 * tell "no next was requested" apart from an explicit next=/account.
 */
export function explicitReturnPath(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\s]/.test(value)
  )
    return undefined;
  try {
    const parsed = new URL(value, "https://siwa.invalid");
    if (
      parsed.origin !== "https://siwa.invalid" ||
      ["/auth", "/auth/callback", "/reset-password"].includes(parsed.pathname)
    )
      return undefined;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return undefined;
  }
}

export function safeReturnPath(value: unknown): string {
  return explicitReturnPath(value) ?? "/account";
}

export function journeyStep(path: string): 1 | 2 | 3 | 4 {
  if (path.startsWith("/book/confirmation/")) return 4;
  if (path.startsWith("/book/payment/")) return 3;
  if (path === "/book/checkout") return 2;
  return 1;
}
/**
 * Where to land after sign-in. An explicit safe next always wins, for
 * staff too: an admin sent to sign in from checkout must return to that
 * checkout, not be diverted to the dashboard. Only when no next was
 * requested do defaults apply (staff to the dashboard, guests to their
 * account).
 */
export function postSignInPath(target: unknown, isStaff: boolean): string {
  const explicit = explicitReturnPath(target);
  if (explicit) return explicit;
  return isStaff ? "/admin" : "/account";
}

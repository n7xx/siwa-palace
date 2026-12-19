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
export function safeReturnPath(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\s]/.test(value)
  )
    return "/account";
  try {
    const parsed = new URL(value, "https://siwa.invalid");
    if (
      parsed.origin !== "https://siwa.invalid" ||
      ["/auth", "/auth/callback", "/reset-password"].includes(parsed.pathname)
    )
      return "/account";
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return "/account";
  }
}

export function journeyStep(path: string): 1 | 2 | 3 | 4 {
  if (path.startsWith("/book/confirmation/")) return 4;
  if (path.startsWith("/book/payment/")) return 3;
  if (path === "/book/checkout") return 2;
  return 1;
}
/**
 * Where to land after sign-in. An explicit destination (for example a
 * checkout the owner/admin came from) always wins, including for staff.
 * Only the generic defaults send staff to the dashboard; the dashboard
 * remains reachable through its explicit navigation entry.
 */
export function postSignInPath(target: unknown, isStaff: boolean): string {
  const path = safeReturnPath(target);
  if (!isStaff) return path;
  return path === "/" || path === "/account" ? "/admin" : path;
}

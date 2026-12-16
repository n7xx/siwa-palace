import { z } from "zod";

export const AUTH_RETURN_KEY = "siwapalace.auth.return";
export const profileSchema = z.object({
  full_name: z.string().trim().max(120),
  phone: z.string().trim().max(30),
  country: z.string().trim().max(80),
});
export const LEGACY_MIN_PASSWORD_LENGTH = 8;
export const INDEPENDENT_MIN_PASSWORD_LENGTH = 12;
export const passwordSchema = z.string().min(LEGACY_MIN_PASSWORD_LENGTH).max(128);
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
/** Where to land after sign-in: admins and staff always open the dashboard; guests return to where they were. */
export function postSignInPath(target: unknown, isStaff: boolean): string {
  const path = safeReturnPath(target);
  if (!isStaff) return path;
  return path === "/admin" || path.startsWith("/admin/") ? path : "/admin";
}

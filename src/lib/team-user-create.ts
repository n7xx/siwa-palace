export type TeamUsernameIssue = "spaces" | "length" | "start" | "characters" | "reserved";

const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "api",
  "auth",
  "bootstrap",
  "dashboard",
  "guest",
  "help",
  "hotel",
  "noreply",
  "no-reply",
  "owner",
  "root",
  "security",
  "siwa",
  "siwapalace",
  "staff",
  "staging",
  "support",
  "system",
  "team",
  "user",
  "users",
]);

/** Exact client mirror of the backend username rule; no silent rewrite. */
export function teamUsernameIssue(value: string): TeamUsernameIssue | null {
  if (/\s/.test(value)) return "spaces";
  if (value.length < 3 || value.length > 32) return "length";
  if (!/^[a-z]/.test(value)) return "start";
  if (!/^[a-z][a-z0-9._-]{2,31}$/.test(value)) return "characters";
  if (RESERVED_USERNAMES.has(value)) return "reserved";
  return null;
}

export function isExpiredReauthError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : JSON.stringify(error ?? "");
  return /admin_reauth_required|reauth_required|google_reauth_required/.test(text);
}

export const GOOGLE_REAUTH_GRANT_MS = 120_000;

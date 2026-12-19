import { ApiError } from "@/lib/api/client";
import { dashboardCopyFor, type DashboardKey } from "@/lib/dashboard-copy";
import type { SiteLang } from "@/lib/locales";

/**
 * Instinct #57: a dashboard load failure must say which failure it is.
 * Permission, session, conflict, connection and server failures used to
 * collapse into one "hotel data could not be loaded" line in unrelated
 * places (staff first login, after saving a room category), so nobody
 * could tell whether to ask an admin, refresh, or check the connection.
 */
export type LoadErrorKind = "permission" | "session" | "conflict" | "connection" | "generic";

const PERMISSION_CODES = new Set([
  "admin_required",
  "staff_required",
  "viewer_read_only",
  "dashboard_access_required",
  "email_unverified",
  "password_change_required",
  "profile_edit_forbidden",
  "customer_data_admin_only",
]);

const SESSION_CODES = new Set(["unauthenticated", "session_expired", "invalid_session"]);

function codeOf(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.code;
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return undefined;
}

export function loadErrorKind(error: unknown): LoadErrorKind {
  const code = codeOf(error);
  if (code && PERMISSION_CODES.has(code)) return "permission";
  if (code && SESSION_CODES.has(code)) return "session";
  if (code && (code.startsWith("conflict") || code.endsWith("_conflict"))) return "conflict";
  if (error instanceof ApiError) {
    if (error.status === 401) return "session";
    if (error.status === 403) return "permission";
    if (error.status === 409) return "conflict";
    if (error.status >= 500) return "connection";
    return "generic";
  }
  // fetch rejects with TypeError on a dropped connection; the API client
  // aborts with TimeoutError/AbortError when the server never answers.
  if (error instanceof TypeError) return "connection";
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return "connection";
  }
  if (code === "unavailable" || code === "independent_api_disabled") return "connection";
  return "generic";
}

const KIND_KEYS: Record<LoadErrorKind, DashboardKey> = {
  permission: "loadErrorPermission",
  session: "loadErrorSession",
  conflict: "loadErrorConflict",
  connection: "loadErrorConnection",
  generic: "loadError",
};

export function loadErrorMessage(lang: SiteLang, error: unknown): string {
  return dashboardCopyFor(lang, KIND_KEYS[loadErrorKind(error)]);
}

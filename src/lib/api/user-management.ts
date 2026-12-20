import { apiJson } from "./client";
import {
  apiCompleteGoogleReauth,
  apiPasskeyStepUp,
  apiReauth,
  apiStartGoogleReauth,
} from "./contracts";

/**
 * Sudo Mode + Trash client adapter (final integrated contract,
 * docs/user-management-security.md + docs/passkey-stepup.md).
 *
 * - GET    /api/admin/sudo/status           -> SudoModeStatus
 * - POST   /api/admin/sudo/open             -> SudoModeStatus
 * - POST   /api/admin/sudo/close            -> SudoModeStatus
 * - GET    /api/admin/users/trash           -> { items: TrashUser[] }
 * - POST   /api/admin/users/:id/restore     -> { ok: true, ... }
 * - DELETE /api/admin/users/:id/permanent   -> { ok: true, ... }
 * - DELETE /api/admin/users/:id             -> move to trash (existing
 *   route, apiDeleteUser in contracts.ts; the account is kept in Trash
 *   for 30 days instead of being erased at once)
 *
 * One reauth contract for every proof: purpose "admin" plus the bound
 * action. Opening Sudo Mode is action "open_sudo" (subjectless),
 * minted by password (POST /api/reauth), Google
 * (POST /api/reauth/google/start + /complete) or passkey
 * (POST /api/reauth/passkey/start + /complete), then spent exactly
 * once as the x-reauth-grant header on POST /api/admin/sudo/open,
 * which binds the ten-minute window to the current session.
 *
 * Restore: a non-admin restore may ride an active sudo window or a
 * fresh "restore_user" grant; restoring an admin always needs the
 * fresh grant, even inside sudo. Permanent deletion always needs a
 * fresh "permanent_delete_user" grant bound to the target plus the
 * typed confirmation identifier; sudo never substitutes.
 */

export const SUDO_SCOPE = "user-management" as const;
export const SUDO_REAUTH_ACTION = "open_sudo" as const;
export const PERMANENT_DELETE_REAUTH_ACTION = "permanent_delete_user" as const;
export const RESTORE_REAUTH_ACTION = "restore_user" as const;
/** Days a deleted account stays restorable in Trash. */
export const TRASH_RETENTION_DAYS = 30;

export interface SudoModeMethods {
  google: boolean;
  password: boolean;
  passkey: boolean;
}

export interface SudoModeStatus {
  active: boolean;
  expiresAt: string | null;
  scope: typeof SUDO_SCOPE;
  methods: SudoModeMethods;
}

export interface TrashUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  /** Highest-privilege role for the label, or null for a guest. */
  role: string | null;
  roles: string[];
  deletedAt: string;
  purgeAfter: string;
  deletedByName: string | null;
  /** Exact identifier the admin types to permanently delete. */
  confirmationIdentifier: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidResponse(): Error {
  return new Error("invalid_response");
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * Parse the sudo status payload. An active window without a parseable
 * expiry is refused: the UI must never show an open window it cannot
 * count down.
 */
export function parseSudoModeStatus(value: unknown): SudoModeStatus {
  if (!isRecord(value) || typeof value["active"] !== "boolean") throw invalidResponse();
  if (value["scope"] !== SUDO_SCOPE) throw invalidResponse();
  const expiresAt = optionalString(value["expiresAt"]);
  if (value["active"] && (!expiresAt || Number.isNaN(Date.parse(expiresAt)))) {
    throw invalidResponse();
  }
  const methods = isRecord(value["methods"]) ? value["methods"] : {};
  return {
    active: value["active"],
    expiresAt: value["active"] ? expiresAt : null,
    scope: SUDO_SCOPE,
    methods: {
      google: methods["google"] === true,
      password: methods["password"] === true,
      passkey: methods["passkey"] === true,
    },
  };
}

const ROLE_PRIORITY = ["admin", "staff", "viewer"] as const;

export function parseTrashUsers(value: unknown): TrashUser[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw invalidResponse();
  return value["items"].map((entry) => {
    if (!isRecord(entry)) throw invalidResponse();
    const id = optionalString(entry["id"]);
    const deletedAt = optionalString(entry["deleted_at"]);
    const purgeAfter = optionalString(entry["purge_after"]);
    const confirmationIdentifier = optionalString(entry["confirmation_identifier"]);
    if (!id || !deletedAt || !purgeAfter || !confirmationIdentifier) throw invalidResponse();
    if (Number.isNaN(Date.parse(deletedAt)) || Number.isNaN(Date.parse(purgeAfter))) {
      throw invalidResponse();
    }
    const roles = Array.isArray(entry["roles"])
      ? entry["roles"].filter((r): r is string => typeof r === "string")
      : [];
    return {
      id,
      name: optionalString(entry["name"]) ?? "",
      email: optionalString(entry["email"]) ?? "",
      username: optionalString(entry["username"]),
      role: ROLE_PRIORITY.find((role) => roles.includes(role)) ?? null,
      roles,
      deletedAt,
      purgeAfter,
      deletedByName: optionalString(entry["deleted_by_name"]),
      confirmationIdentifier,
    };
  });
}

/** Milliseconds left in the sudo window; 0 when closed or expired. */
export function sudoRemainingMs(
  status: Pick<SudoModeStatus, "active" | "expiresAt"> | null | undefined,
  now: number = Date.now(),
): number {
  if (!status?.active || !status.expiresAt) return 0;
  const expires = Date.parse(status.expiresAt);
  if (Number.isNaN(expires)) return 0;
  return Math.max(0, expires - now);
}

/** Countdown label in mm:ss (hours fold into minutes, e.g. 75:00). */
export function formatSudoCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Whole days left before a trashed account is purged. Any partial day
 * still counts as a day left; once purgeAfter passes it is 0.
 */
export function trashDaysRemaining(purgeAfter: string, now: number = Date.now()): number {
  const purge = Date.parse(purgeAfter);
  if (Number.isNaN(purge) || purge <= now) return 0;
  return Math.ceil((purge - now) / 86_400_000);
}

export async function apiGetSudoMode(): Promise<SudoModeStatus> {
  return parseSudoModeStatus(await apiJson<unknown>("/admin/sudo/status"));
}

export async function apiCloseSudoMode(): Promise<SudoModeStatus> {
  return parseSudoModeStatus(
    await apiJson<unknown>("/admin/sudo/close", {
      method: "POST",
      json: { scope: SUDO_SCOPE },
    }),
  );
}

/** Spend a fresh open_sudo grant to open the session-bound window. */
export async function apiOpenSudoModeWithGrant(grant: string): Promise<SudoModeStatus> {
  return parseSudoModeStatus(
    await apiJson<unknown>("/admin/sudo/open", {
      method: "POST",
      json: { scope: SUDO_SCOPE },
      headers: { "x-reauth-grant": grant },
    }),
  );
}

/** Open Sudo Mode with the account password. */
export async function apiOpenSudoModeWithPassword(password: string): Promise<SudoModeStatus> {
  const grant = await apiReauth(password, "admin", undefined, {
    action: SUDO_REAUTH_ACTION,
  });
  return apiOpenSudoModeWithGrant(grant);
}

/** Open Sudo Mode with a registered passkey (Google/password remain). */
export async function apiOpenSudoModeWithPasskey(): Promise<SudoModeStatus> {
  const grant = await apiPasskeyStepUp({ binding: { action: SUDO_REAUTH_ACTION } });
  return apiOpenSudoModeWithGrant(grant.grant);
}

/** Start the Google confirmation that opens Sudo Mode. */
export async function apiStartSudoModeGoogleReauth(): Promise<string> {
  return apiStartGoogleReauth({ action: SUDO_REAUTH_ACTION });
}

/**
 * Finish the Google confirmation after the redirect back: the minted
 * open_sudo grant is spent on the open endpoint, binding sudo to the
 * fresh Google session the browser now holds.
 */
export async function apiCompleteSudoModeGoogleReauth(challenge: string): Promise<SudoModeStatus> {
  const grant = await apiCompleteGoogleReauth(challenge);
  if (grant.action !== SUDO_REAUTH_ACTION || grant.subjectId !== null) {
    throw invalidResponse();
  }
  return apiOpenSudoModeWithGrant(grant.grant);
}

export async function apiListTrashUsers(): Promise<TrashUser[]> {
  return parseTrashUsers(await apiJson<unknown>("/admin/users/trash"));
}

/**
 * Restore a trashed account. Without a grant this rides an active
 * sudo window (non-admin targets only, enforced server-side); with a
 * fresh restore_user grant it works for admins and outside sudo.
 */
export async function apiRestoreTrashUser(userId: string, grant?: string): Promise<void> {
  await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/restore`, {
    method: "POST",
    json: {},
    ...(grant ? { headers: { "x-reauth-grant": grant } } : {}),
  });
}

/** Mint the fresh password grant an admin restore is bound to. */
export async function apiMintRestoreGrant(password: string, userId: string): Promise<string> {
  return apiReauth(password, "admin", undefined, {
    action: RESTORE_REAUTH_ACTION,
    subjectId: userId,
  });
}

/** Start the Google confirmation an admin restore is bound to. */
export async function apiStartRestoreGoogleReauth(userId: string): Promise<string> {
  return apiStartGoogleReauth({ action: RESTORE_REAUTH_ACTION, subjectId: userId });
}

/** Mint the fresh password grant a permanent deletion is bound to. */
export async function apiMintPermanentDeleteGrant(
  password: string,
  userId: string,
): Promise<string> {
  return apiReauth(password, "admin", undefined, {
    action: PERMANENT_DELETE_REAUTH_ACTION,
    subjectId: userId,
  });
}

/** Start the Google confirmation a permanent deletion is bound to. */
export async function apiStartPermanentDeleteGoogleReauth(userId: string): Promise<string> {
  return apiStartGoogleReauth({ action: PERMANENT_DELETE_REAUTH_ACTION, subjectId: userId });
}

/**
 * Permanently erase a trashed account. `confirmation` is the typed
 * confirmation identifier; `grant` is the fresh single-use reauth
 * grant bound to this exact user.
 */
export async function apiPermanentDeleteUser(
  userId: string,
  confirmation: string,
  grant: string,
): Promise<void> {
  await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/permanent`, {
    method: "DELETE",
    json: { confirmation },
    headers: { "x-reauth-grant": grant },
  });
}

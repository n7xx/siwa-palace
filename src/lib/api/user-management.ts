import { apiJson } from "./client";
import { apiReauth, apiStartGoogleReauth } from "./contracts";

/**
 * Sudo Mode + Trash client adapter (frontend half of the approved plan).
 *
 * Contract consumed from the backend branch:
 * - GET    /api/admin/users/sudo-mode        -> SudoModeStatus
 * - POST   /api/admin/users/sudo-mode/close  -> SudoModeStatus
 * - GET    /api/admin/users/trash            -> { users: TrashUser[] }
 * - POST   /api/admin/users/:id/restore      -> { ok: true, ... }
 * - DELETE /api/admin/users/:id/permanent    -> { ok: true, ... }
 * - DELETE /api/admin/users/:id              -> move to trash (existing
 *   route, apiDeleteUser in contracts.ts; the account is kept in Trash
 *   for 30 days instead of being erased at once)
 *
 * Opening Sudo Mode reuses the existing reauth machinery, adapted with
 * an explicit purpose and scope so the confirmation cannot be spent on
 * anything else:
 * - Password: POST /api/reauth with
 *   { password, purpose: "admin", action: "sudo_user_management",
 *     scope: "user-management" }
 * - Google: POST /api/reauth/google/start with
 *   { purpose: "admin", action: "sudo_user_management",
 *     scope: "user-management" }, then the existing Google redirect and
 *   POST /api/reauth/google/complete { challenge }.
 * A successful opening confirmation is expected to open the sudo window
 * on the server (session-bound) and answer with the SudoModeStatus,
 * either bare or wrapped as { sudo: status } / { status }. A bare
 * { grant } answer is also accepted: the adapter then re-reads
 * GET /sudo-mode, which must report the opened window. There is no
 * separate "open" endpoint in this contract.
 *
 * Permanent deletion from Trash follows the existing delete pattern:
 * a fresh, single-use reauth grant bound to
 * action "permanent_delete_user" + subjectId (password via /reauth,
 * Google via /reauth/google/start + complete), sent as the
 * x-reauth-grant header, plus the typed confirmation in the JSON body
 * as { confirmation }. Restore and permanent deletion are expected to
 * require an active sudo window on the server; the UI also gates them.
 */

export const SUDO_SCOPE = "user-management" as const;
export const SUDO_REAUTH_ACTION = "sudo_user_management" as const;
export const PERMANENT_DELETE_REAUTH_ACTION = "permanent_delete_user" as const;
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
  role: string | null;
  deletedAt: string;
  purgeAfter: string;
  deletedByName: string | null;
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
 * Parse a sudo status payload. Accepts the bare contract object and
 * the wrapped variants { sudo } / { status } so the parallel backend
 * branch has one obvious shape to align to without breaking the UI.
 * An active window without a parseable expiry is refused: the UI must
 * never show an open window it cannot count down.
 */
export function parseSudoModeStatus(value: unknown): SudoModeStatus {
  const row = isRecord(value)
    ? isRecord(value["sudo"])
      ? value["sudo"]
      : isRecord(value["status"])
        ? value["status"]
        : value
    : null;
  if (!row || typeof row["active"] !== "boolean") throw invalidResponse();
  const scope = row["scope"];
  if (scope !== undefined && scope !== SUDO_SCOPE) throw invalidResponse();
  const expiresAt = optionalString(row["expiresAt"]);
  if (row["active"] && (!expiresAt || Number.isNaN(Date.parse(expiresAt)))) {
    throw invalidResponse();
  }
  const methods = isRecord(row["methods"]) ? row["methods"] : {};
  return {
    active: row["active"],
    expiresAt: row["active"] ? expiresAt : null,
    scope: SUDO_SCOPE,
    methods: {
      google: methods["google"] === true,
      password: methods["password"] === true,
      passkey: methods["passkey"] === true,
    },
  };
}

export function parseTrashUsers(value: unknown): TrashUser[] {
  if (!isRecord(value) || !Array.isArray(value["users"])) throw invalidResponse();
  return value["users"].map((entry) => {
    if (!isRecord(entry)) throw invalidResponse();
    const id = optionalString(entry["id"]);
    const deletedAt = optionalString(entry["deletedAt"]);
    const purgeAfter = optionalString(entry["purgeAfter"]);
    if (!id || !deletedAt || !purgeAfter) throw invalidResponse();
    if (Number.isNaN(Date.parse(deletedAt)) || Number.isNaN(Date.parse(purgeAfter))) {
      throw invalidResponse();
    }
    return {
      id,
      name: optionalString(entry["name"]) ?? "",
      email: optionalString(entry["email"]) ?? "",
      username: optionalString(entry["username"]),
      role: optionalString(entry["role"]),
      deletedAt,
      purgeAfter,
      deletedByName: optionalString(entry["deletedByName"]),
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
  return parseSudoModeStatus(await apiJson<unknown>("/admin/users/sudo-mode"));
}

export async function apiCloseSudoMode(): Promise<SudoModeStatus> {
  return parseSudoModeStatus(
    await apiJson<unknown>("/admin/users/sudo-mode/close", { method: "POST", json: {} }),
  );
}

/**
 * Open Sudo Mode with the account password through the existing reauth
 * endpoint, bound to the user-management scope. See the module header
 * for the exact payload and the accepted response shapes.
 */
export async function apiOpenSudoModeWithPassword(password: string): Promise<SudoModeStatus> {
  const value = await apiJson<unknown>("/reauth", {
    json: {
      password,
      purpose: "admin",
      action: SUDO_REAUTH_ACTION,
      scope: SUDO_SCOPE,
    },
  });
  if (isRecord(value) && typeof value["grant"] === "string" && value["active"] === undefined) {
    // Grant-only answer: the server opened the window while minting.
    return apiGetSudoMode();
  }
  return parseSudoModeStatus(value);
}

/** Start the Google confirmation that opens Sudo Mode. */
export async function apiStartSudoModeGoogleReauth(): Promise<string> {
  return apiStartGoogleReauth({ action: SUDO_REAUTH_ACTION, scope: SUDO_SCOPE });
}

/**
 * Finish the Google confirmation after the redirect back. Accepts a
 * status answer directly, or a grant answer followed by a status
 * re-read (the window opens server-side on completion).
 */
export async function apiCompleteSudoModeGoogleReauth(challenge: string): Promise<SudoModeStatus> {
  const value = await apiJson<unknown>("/reauth/google/complete", { json: { challenge } });
  if (isRecord(value) && typeof value["grant"] === "string" && value["active"] === undefined) {
    const action = value["action"];
    if (action != null && action !== SUDO_REAUTH_ACTION) throw invalidResponse();
    return apiGetSudoMode();
  }
  return parseSudoModeStatus(value);
}

export async function apiListTrashUsers(): Promise<TrashUser[]> {
  return parseTrashUsers(await apiJson<unknown>("/admin/users/trash"));
}

export async function apiRestoreTrashUser(userId: string): Promise<void> {
  await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/restore`, {
    method: "POST",
    json: {},
  });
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
 * username/email the admin entered; `grant` is the fresh single-use
 * reauth grant bound to this exact user.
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

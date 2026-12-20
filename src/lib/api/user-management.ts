import { apiJson } from "./client";
import { apiReauth } from "./contracts";

/**
 * User Trash client adapter (password-only reauth, backend 0044,
 * docs/user-management-security.md).
 *
 * - GET    /api/admin/users/trash           -> { items: TrashUser[] }
 * - POST   /api/admin/users/:id/restore     -> { ok: true, ... }
 * - DELETE /api/admin/users/:id/permanent   -> { ok: true, ... }
 * - DELETE /api/admin/users/:id             -> move to trash (existing
 *   route, apiDeleteUser in contracts.ts; the account is kept in Trash
 *   for 30 days instead of being erased at once)
 *
 * Every restore and permanent deletion spends its own fresh grant,
 * minted with the admin's own Siwa password and bound to that exact
 * action and target. There is no elevation window and no provider
 * confirmation. Permanent deletion also needs the typed confirmation
 * identifier.
 */

export const PERMANENT_DELETE_REAUTH_ACTION = "permanent_delete_user" as const;
export const RESTORE_REAUTH_ACTION = "restore_user" as const;
/** Days a deleted account stays restorable in Trash. */
export const TRASH_RETENTION_DAYS = 30;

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

/**
 * Whole days left before a trashed account is purged. Any partial day
 * still counts as a day left; once purgeAfter passes it is 0.
 */
export function trashDaysRemaining(purgeAfter: string, now: number = Date.now()): number {
  const purge = Date.parse(purgeAfter);
  if (Number.isNaN(purge) || purge <= now) return 0;
  return Math.ceil((purge - now) / 86_400_000);
}

export async function apiListTrashUsers(): Promise<TrashUser[]> {
  return parseTrashUsers(await apiJson<unknown>("/admin/users/trash"));
}

/** Mint the fresh password grant a restore is bound to. */
export async function apiMintRestoreGrant(password: string, userId: string): Promise<string> {
  return apiReauth(password, "admin", undefined, {
    action: RESTORE_REAUTH_ACTION,
    subjectId: userId,
  });
}

/** Restore a trashed account, spending its fresh bound grant. */
export async function apiRestoreTrashUser(userId: string, grant: string): Promise<void> {
  await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/restore`, {
    method: "POST",
    json: {},
    headers: { "x-reauth-grant": grant },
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

import type { Pool, PoolClient } from "pg";
import { PRIVILEGED_REAUTH_TTL_SECONDS } from "./auth.js";
import { audit, consumeReauthGrant, type Identity, type ReauthAction } from "./identity.js";

/**
 * Sudo Mode + user trash core (migration 0042).
 *
 * Sudo is a server-side elevation bound to one admin, one Better Auth
 * session and one scope ('user-management') for a fixed ten minutes.
 * It only ever substitutes for the per-operation reauth grant on
 * NON-admin targets (create viewer/staff, disable/enable/revoke-role/
 * reset-password/soft-delete/restore of a non-admin). Anything that
 * touches an admin account, creates an admin, or permanently deletes
 * anyone always needs its own fresh, operation-bound reauth grant,
 * even inside sudo. Outside sudo the pre-existing per-operation grants
 * keep working unchanged, so sudo is an addition, never a weakening.
 */

export const SUDO_SCOPE = "user-management" as const;
export type SudoScope = typeof SUDO_SCOPE;
export const SUDO_TTL_SECONDS = 10 * 60;
export const USER_TRASH_RETENTION_DAYS = 30;

export type SudoAuthMethod = "password" | "google" | "passkey";
export type SudoCloseReason =
  | "explicit"
  | "expired"
  | "replaced"
  | "logout"
  | "password_change"
  | "password_reset"
  | "role_revoked"
  | "session_revocation"
  | "account_disabled"
  | "account_trashed";

export interface SudoSessionRow {
  id: string;
  user_id: string;
  session_id: string;
  scope: string;
  auth_method: SudoAuthMethod;
  opened_at: Date;
  expires_at: Date;
  last_used_at: Date | null;
}

export interface SudoStatus {
  active: boolean;
  scope: SudoScope;
  openedAt: Date | null;
  expiresAt: Date | null;
  remainingSeconds: number;
  authMethod: SudoAuthMethod | null;
}

export function isSudoScope(value: unknown): value is SudoScope {
  return value === SUDO_SCOPE;
}

export function sudoStatusFromRow(row: SudoSessionRow | null, now = new Date()): SudoStatus {
  if (!row || new Date(row.expires_at).getTime() <= now.getTime()) {
    return {
      active: false,
      scope: SUDO_SCOPE,
      openedAt: null,
      expiresAt: null,
      remainingSeconds: 0,
      authMethod: null,
    };
  }
  const expiresAt = new Date(row.expires_at);
  return {
    active: true,
    scope: SUDO_SCOPE,
    openedAt: new Date(row.opened_at),
    expiresAt,
    remainingSeconds: Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)),
    authMethod: row.auth_method,
  };
}

/**
 * Typed permanent-delete confirmation: the admin types the account's
 * identifier (username for username accounts, email otherwise).
 * Comparison is trimmed and case-insensitive; anything else refuses.
 */
export function permanentDeleteConfirmationMatches(
  confirmation: string,
  identifier: string,
): boolean {
  const typed = confirmation.trim().toLowerCase();
  return typed.length > 0 && typed === identifier.trim().toLowerCase();
}

export function trashPurgeAfter(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + USER_TRASH_RETENTION_DAYS * 24 * 3600 * 1000);
}

export function isTrashRestorable(
  deletedAt: Date | string | null | undefined,
  purgeAfter: Date | string | null | undefined,
  now = new Date(),
): boolean {
  if (!deletedAt || !purgeAfter) return false;
  return new Date(purgeAfter).getTime() > now.getTime();
}

const SUDO_COLUMNS = `id, user_id, session_id, scope, auth_method, opened_at, expires_at, last_used_at`;

/**
 * Close every still-open sudo row for a user (optionally one session),
 * auditing each close. Callers run this inside their transaction before
 * deleting sessions, so the audit survives even though the sudo row
 * itself would cascade away with the session.
 */
export async function closeSudoSessions(
  db: Pool | PoolClient,
  input: {
    userId: string;
    reason: SudoCloseReason;
    actorId?: string | null;
    sessionId?: string;
  },
): Promise<number> {
  const closed = await db.query<{ id: string; scope: string; expires_at: Date }>(
    `UPDATE sudo_sessions
        SET closed_at = now(), closed_reason = $3
      WHERE user_id = $1 AND closed_at IS NULL
        AND ($2::text IS NULL OR session_id = $2)
      RETURNING id, scope, expires_at`,
    [input.userId, input.sessionId ?? null, input.reason],
  );
  for (const row of closed.rows) {
    await audit(db, input.actorId ?? input.userId, "sudo.closed", input.userId, {
      scope: row.scope,
      reason: input.reason,
      expiresAt: new Date(row.expires_at).toISOString(),
    });
  }
  return closed.rowCount ?? 0;
}

/**
 * The open sudo row for this exact admin session, or null. An expired
 * row is closed (audited as expired) on observation so expiry is a
 * recorded state transition, not just a failed comparison.
 */
export async function activeSudoSession(
  pool: Pool,
  identity: Pick<Identity, "userId" | "sessionId">,
): Promise<SudoSessionRow | null> {
  const found = await pool.query<SudoSessionRow>(
    `SELECT ${SUDO_COLUMNS} FROM sudo_sessions
      WHERE user_id = $1 AND session_id = $2 AND scope = $3 AND closed_at IS NULL`,
    [identity.userId, identity.sessionId, SUDO_SCOPE],
  );
  const row = found.rows[0] ?? null;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await closeSudoSessions(pool, {
      userId: identity.userId,
      sessionId: identity.sessionId,
      reason: "expired",
    });
    return null;
  }
  return row;
}

export type UserManagementAuthorization = { via: "sudo"; sudoId: string } | { via: "reauth" };

/**
 * Authorize one user-management operation. Sudo is consulted only when
 * the caller has already established the target is a non-admin (or the
 * account being created is viewer/staff); otherwise, and whenever sudo
 * is inactive, the existing fresh operation-bound grant must be spent.
 * A grant presented alongside active sudo is left unspent.
 *
 * This is the pre-transaction check. Sudo use is revalidated inside the
 * operation transaction by confirmSudoUse, which is also where the
 * sudo.used audit row is written, so an operation that rolls back
 * never claims a sudo use and a sudo closed/expired mid-flight cannot
 * authorize the commit.
 */
export async function authorizeUserManagement(
  pool: Pool,
  identity: Identity,
  grant: string,
  input: {
    sudoEligible: boolean;
    reauthAction: ReauthAction;
    subjectId?: string | null;
  },
): Promise<UserManagementAuthorization | null> {
  if (input.sudoEligible) {
    const sudo = await activeSudoSession(pool, identity);
    if (sudo) return { via: "sudo", sudoId: sudo.id };
  }
  const consumed = await consumeReauthGrant(
    pool,
    identity.userId,
    grant,
    "admin",
    PRIVILEGED_REAUTH_TTL_SECONDS,
    undefined,
    { action: input.reauthAction, subjectId: input.subjectId ?? null },
  );
  return consumed ? { via: "reauth" } : null;
}

/**
 * In-transaction sudo revalidation + use audit. Returns false when the
 * sudo row expired, was closed, or the actor stopped being a usable
 * admin between the route guard and commit; the caller must roll back
 * and refuse. Reauth-authorized operations are already proven by the
 * consumed grant and pass through.
 */
export async function confirmSudoUse(
  client: PoolClient,
  identity: Identity,
  authorization: UserManagementAuthorization,
  input: { operation: string; subjectId?: string | null },
): Promise<boolean> {
  if (authorization.via === "reauth") return true;
  const updated = await client.query(
    `UPDATE sudo_sessions s SET last_used_at = now()
      WHERE s.id = $1 AND s.user_id = $2 AND s.session_id = $3 AND s.scope = $4
        AND s.closed_at IS NULL AND s.expires_at > now()
        AND EXISTS (
          SELECT 1 FROM user_roles r JOIN "user" u ON u.id = r.user_id
           WHERE r.user_id = $2 AND r.role = 'admin'
             AND u.disabled_at IS NULL AND u.deleted_at IS NULL
        )
      RETURNING s.id`,
    [authorization.sudoId, identity.userId, identity.sessionId, SUDO_SCOPE],
  );
  if (!updated.rowCount) return false;
  await audit(client, identity.userId, "sudo.used", input.subjectId ?? null, {
    scope: SUDO_SCOPE,
    operation: input.operation,
  });
  return true;
}

/**
 * Bounded purge of trash rows whose 30 days have elapsed. Runs from the
 * maintenance tick and opportunistically when an admin opens the trash
 * list, so retention is enforced even while the scheduler is disabled.
 * Each account is deleted in the same serialized transaction shape as
 * the manual permanent delete, with its own audit row; accounts still
 * inside the window are never touched, and an admin account is skipped
 * (left in trash) if no other usable admin remains.
 */
export async function purgeExpiredTrashedUsers(
  pool: Pool,
  input: { actorId: string; trigger: "maintenance" | "opportunistic"; limit?: number },
): Promise<{ purged: number; skippedLastAdmin: number }> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize with disable/revoke/trash so last-admin accounting and
    // target state cannot race a concurrent admin action.
    await client.query(`SELECT pg_advisory_xact_lock(6002)`);
    const expiredRows = await client.query<{
      id: string;
      email: string;
      deleted_at: Date;
      purge_after: Date;
      username: string | null;
      credential_kind: string | null;
    }>(
      `SELECT u.id, u.email, u.deleted_at, u.purge_after,
              tc.username, tc.credential_kind
         FROM "user" u
         LEFT JOIN team_credentials tc ON tc.user_id = u.id
        WHERE u.deleted_at IS NOT NULL AND u.purge_after <= now()
        ORDER BY u.purge_after ASC, u.id ASC
        LIMIT $1
        FOR UPDATE OF u`,
      [limit],
    );
    const expired = {
      rows: [] as Array<(typeof expiredRows.rows)[number] & { roles: string[] }>,
    };
    for (const row of expiredRows.rows) {
      const roles = await client.query<{ role: string }>(
        `SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role`,
        [row.id],
      );
      expired.rows.push({ ...row, roles: roles.rows.map((r) => r.role) });
    }
    let purged = 0;
    let skippedLastAdmin = 0;
    for (const row of expired.rows) {
      if (row.roles.includes("admin")) {
        const usableAdmins = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM user_roles r JOIN "user" u ON u.id = r.user_id
            WHERE r.role = 'admin' AND u.disabled_at IS NULL AND u.deleted_at IS NULL
              AND u.id <> $1`,
          [row.id],
        );
        if ((usableAdmins.rows[0]?.n ?? 0) < 1) {
          skippedLastAdmin += 1;
          continue;
        }
      }
      await client.query(`DELETE FROM verification WHERE identifier = $1`, [row.email]);
      await client.query(
        `DELETE FROM invitations WHERE lower(email) = lower($1) AND status = 'pending'`,
        [row.email],
      );
      await client.query(`DELETE FROM "user" WHERE id = $1`, [row.id]);
      await audit(client, input.actorId, "admin.user_purged", row.id, {
        ...(row.credential_kind === "username" ? { username: row.username } : { email: row.email }),
        roles: row.roles,
        deletedAt: new Date(row.deleted_at).toISOString(),
        purgeAfter: new Date(row.purge_after).toISOString(),
        trigger: input.trigger,
        automatic: true,
      });
      purged += 1;
    }
    await client.query("COMMIT");
    return { purged, skippedLastAdmin };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

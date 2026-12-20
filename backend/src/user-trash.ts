import type { Pool, PoolClient } from "pg";
import { PRIVILEGED_REAUTH_TTL_SECONDS } from "./auth.js";
import { audit, consumeReauthGrant, type Identity, type ReauthAction } from "./identity.js";

/**
 * User trash core (migration 0042) under password-only reauth (0044).
 *
 * Sudo Mode is retired: there is no elevation window, and every
 * sensitive user-management operation spends its own fresh,
 * operation-bound, session-bound password reauth grant. The
 * sudo_sessions table stays dormant for rollback; migration 0044
 * closed every open row, and closeLegacySudoSessions below only
 * closes rows a rolling old-code deploy might still create, so a
 * legacy elevation can never outlive logout, a password change or a
 * revocation. Nothing authorizes from sudo_sessions anymore.
 */

export const USER_TRASH_RETENTION_DAYS = 30;

export type LegacySudoCloseReason =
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

/**
 * Close every still-open legacy sudo row for a user (optionally one
 * session), auditing each close. Callers run this inside their
 * transaction before deleting sessions, so the audit survives even
 * though the row itself would cascade away with the session.
 */
export async function closeLegacySudoSessions(
  db: Pool | PoolClient,
  input: {
    userId: string;
    reason: LegacySudoCloseReason;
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
 * Authorize one sensitive user-management operation: the fresh,
 * operation-bound, session-bound password grant must be spent. There
 * is no sudo shortcut for any target, admin or not.
 */
export async function authorizeUserManagement(
  pool: Pool | PoolClient,
  identity: Identity,
  grant: string,
  input: {
    reauthAction: ReauthAction;
    subjectId?: string | null;
  },
): Promise<boolean> {
  return consumeReauthGrant(
    pool,
    identity.userId,
    grant,
    "admin",
    PRIVILEGED_REAUTH_TTL_SECONDS,
    identity.sessionId,
    { action: input.reauthAction, subjectId: input.subjectId ?? null },
  );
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

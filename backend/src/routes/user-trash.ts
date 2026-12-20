import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { deriveAccountStatus } from "../account-status.js";
import { audit, deny, requireAdmin } from "../identity.js";
import { parsePagination } from "../pagination.js";
import {
  USER_TRASH_RETENTION_DAYS,
  authorizeUserManagement,
  isTrashRestorable,
  permanentDeleteConfirmationMatches,
  purgeExpiredTrashedUsers,
} from "../user-trash.js";
import type { RouteContext } from "./context.js";

/**
 * User trash endpoints (migration 0042, password-only reauth 0044).
 *
 * Contract:
 * - GET    /api/admin/users/trash            trashed accounts (admin only)
 * - POST   /api/admin/users/:id/restore      restore within 30 days
 * - DELETE /api/admin/users/:id/permanent    hard delete, trash only
 *
 * Restore and permanent deletion each spend a fresh, operation-bound,
 * session-bound password reauth grant (restore_user /
 * permanent_delete_user bound to the target). Sudo Mode endpoints are
 * gone: no elevation window substitutes for either proof.
 */

const permanentDeleteSchema = z.object({ confirmation: z.string().min(1).max(254) }).strict();

interface TrashTarget {
  id: string;
  email: string;
  email_verified: boolean;
  disabled_at: Date | null;
  deleted_at: Date | null;
  purge_after: Date | null;
  pre_trash_disabled_at: Date | null;
  pre_trash_disabled_by: string | null;
  username: string | null;
  credential_kind: string | null;
  must_change_password: boolean;
  roles: string[];
}

const TRASH_TARGET_SELECT = `
  SELECT u.id, u.email, u.email_verified, u.disabled_at, u.deleted_at,
         u.purge_after, u.pre_trash_disabled_at, u.pre_trash_disabled_by,
         tc.username, tc.credential_kind,
         COALESCE(tc.must_change_password, false) AS must_change_password,
         COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
           FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
    FROM "user" u
    LEFT JOIN team_credentials tc ON tc.user_id = u.id
    LEFT JOIN user_roles r ON r.user_id = u.id`;

function confirmationIdentifier(
  target: Pick<TrashTarget, "email" | "username" | "credential_kind">,
): string {
  return target.credential_kind === "username" && target.username ? target.username : target.email;
}

export function registerUserTrashRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get("/api/admin/users/trash", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    // Opportunistic retention enforcement: expired trash is purged
    // (bounded, audited) before listing, even if the maintenance
    // scheduler is disabled in this environment.
    await purgeExpiredTrashedUsers(ctx.pool, {
      actorId: identity.userId,
      trigger: "opportunistic",
    });
    const { limit, offset } = parsePagination(req.query as { limit?: string; offset?: string });
    const [rows, total] = await Promise.all([
      ctx.pool.query(
        `SELECT u.id, u.name,
                CASE WHEN tc.credential_kind = 'username' THEN '' ELSE u.email END AS email,
                u.email_verified, u.created_at, u.disabled_at,
                u.deleted_at, u.deleted_by, deleter.name AS deleted_by_name, u.purge_after,
                tc.username, tc.credential_kind,
                COALESCE(tc.must_change_password, false) AS must_change_password,
                COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                  FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
           FROM "user" u
           LEFT JOIN team_credentials tc ON tc.user_id = u.id
           LEFT JOIN user_roles r ON r.user_id = u.id
           LEFT JOIN "user" deleter ON deleter.id = u.deleted_by
          WHERE u.deleted_at IS NOT NULL
          GROUP BY u.id, tc.user_id, deleter.name
          ORDER BY u.deleted_at DESC, u.id
          LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      ctx.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM "user" WHERE deleted_at IS NOT NULL`,
      ),
    ]);
    return {
      items: rows.rows.map((row) => ({
        ...row,
        account_status: "trashed",
        confirmation_identifier:
          row.credential_kind === "username" && row.username ? row.username : row.email,
      })),
      total: total.rows[0]?.total ?? 0,
      limit,
      offset,
      retentionDays: USER_TRASH_RETENTION_DAYS,
    };
  });

  app.post("/api/admin/users/:id/restore", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const pre = await ctx.pool.query<TrashTarget>(
      `${TRASH_TARGET_SELECT} WHERE u.id = $1 GROUP BY u.id, tc.user_id`,
      [id],
    );
    const target = pre.rows[0];
    if (!target) return deny(reply, 404, "user_not_found");
    if (!target.deleted_at) return deny(reply, 409, "not_in_trash");
    if (!isTrashRestorable(target.deleted_at, target.purge_after)) {
      return deny(reply, 410, "trash_expired");
    }
    // Every restore, admin or not, spends a fresh restore_user grant
    // bound to this target and this session.
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      { reauthAction: "restore_user", subjectId: id },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");

    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(6002)`);
      const actor = await client.query(
        `SELECT 1 FROM user_roles r JOIN "user" u ON u.id = r.user_id
          WHERE r.user_id = $1 AND r.role = 'admin'
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
          FOR SHARE OF r, u`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      await client.query(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, [id]);
      const locked = await client.query<TrashTarget>(
        `${TRASH_TARGET_SELECT} WHERE u.id = $1 GROUP BY u.id, tc.user_id`,
        [id],
      );
      const row = locked.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "user_not_found");
      }
      if (!row.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "not_in_trash");
      }
      if (!isTrashRestorable(row.deleted_at, row.purge_after)) {
        await client.query("ROLLBACK");
        return deny(reply, 410, "trash_expired");
      }
      // Restore the exact pre-trash disabled state; sessions and reauth
      // proofs revoked at trash time are never resurrected.
      await client.query(
        `UPDATE "user"
            SET deleted_at = NULL, deleted_by = NULL, purge_after = NULL,
                disabled_at = pre_trash_disabled_at,
                disabled_by = pre_trash_disabled_by,
                pre_trash_disabled_at = NULL, pre_trash_disabled_by = NULL,
                updated_at = now()
          WHERE id = $1`,
        [id],
      );
      const accountStatus = deriveAccountStatus({
        disabledAt: row.pre_trash_disabled_at,
        mustChangePassword: row.must_change_password,
        emailVerified: row.email_verified,
        hasTeamCredential: row.credential_kind !== null,
      });
      await audit(client, identity.userId, "admin.restore_user", id, {
        ...(row.credential_kind === "username" ? { username: row.username } : { email: row.email }),
        roles: row.roles,
        deletedAt: new Date(row.deleted_at).toISOString(),
        accountStatus,
        authorization: "reauth",
      });
      await client.query("COMMIT");
      return { ok: true, id, restored: true, accountStatus };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/admin/users/:id/permanent", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (id === identity.userId) return deny(reply, 409, "cannot_delete_self");
    const parsed = permanentDeleteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_confirmation");
    const pre = await ctx.pool.query<TrashTarget>(
      `${TRASH_TARGET_SELECT} WHERE u.id = $1 GROUP BY u.id, tc.user_id`,
      [id],
    );
    const target = pre.rows[0];
    if (!target) return deny(reply, 404, "user_not_found");
    if (!target.deleted_at) return deny(reply, 409, "permanent_delete_requires_trash");
    // Typed confirmation is checked before the fresh grant is spent, so
    // a typo does not burn the admin's reauth proof.
    if (
      !permanentDeleteConfirmationMatches(parsed.data.confirmation, confirmationIdentifier(target))
    ) {
      await audit(ctx.pool, identity.userId, "admin.permanent_delete_rejected", id, {
        reason: "confirmation_mismatch",
      });
      return deny(reply, 400, "invalid_confirmation");
    }
    // A fresh permanent_delete_user grant bound to this exact target
    // and session is always required.
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      { reauthAction: "permanent_delete_user", subjectId: id },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");

    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(6002)`);
      const actor = await client.query(
        `SELECT 1 FROM user_roles r JOIN "user" u ON u.id = r.user_id
          WHERE r.user_id = $1 AND r.role = 'admin'
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
          FOR SHARE OF r, u`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      await client.query(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, [id]);
      const locked = await client.query<TrashTarget>(
        `${TRASH_TARGET_SELECT} WHERE u.id = $1 GROUP BY u.id, tc.user_id`,
        [id],
      );
      const row = locked.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "user_not_found");
      }
      if (!row.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "permanent_delete_requires_trash");
      }
      if (
        !permanentDeleteConfirmationMatches(parsed.data.confirmation, confirmationIdentifier(row))
      ) {
        await client.query("ROLLBACK");
        return deny(reply, 400, "invalid_confirmation");
      }
      if (row.roles.includes("admin")) {
        const usableAdmins = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM user_roles r JOIN "user" u ON u.id = r.user_id
            WHERE r.role = 'admin' AND u.disabled_at IS NULL AND u.deleted_at IS NULL
              AND u.id <> $1`,
          [id],
        );
        if ((usableAdmins.rows[0]?.n ?? 0) < 1) {
          await audit(client, identity.userId, "admin.permanent_delete_rejected", id, {
            reason: "last_admin",
          });
          await client.query("COMMIT");
          return deny(reply, 409, "last_admin");
        }
      }
      await client.query(`DELETE FROM verification WHERE identifier = $1`, [row.email]);
      await client.query(
        `DELETE FROM invitations WHERE lower(email) = lower($1) AND status = 'pending'`,
        [row.email],
      );
      await client.query(`DELETE FROM "user" WHERE id = $1`, [id]);
      await audit(client, identity.userId, "admin.permanent_delete_user", id, {
        ...(row.credential_kind === "username" ? { username: row.username } : { email: row.email }),
        roles: row.roles,
        deletedAt: new Date(row.deleted_at).toISOString(),
        purgeAfter: row.purge_after ? new Date(row.purge_after).toISOString() : null,
        authorization: "reauth",
      });
      await client.query("COMMIT");
      return { ok: true, permanentlyDeleted: id };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

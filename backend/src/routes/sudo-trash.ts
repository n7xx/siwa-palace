import type { FastifyInstance } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { z } from "zod";
import { PRIVILEGED_REAUTH_TTL_SECONDS } from "../auth.js";
import { deriveAccountStatus } from "../account-status.js";
import {
  audit,
  consumeRateLimit,
  consumeReauthGrantDetailed,
  deny,
  requireAdmin,
} from "../identity.js";
import { parsePagination } from "../pagination.js";
import {
  SUDO_SCOPE,
  SUDO_TTL_SECONDS,
  USER_TRASH_RETENTION_DAYS,
  activeSudoSession,
  authorizeUserManagement,
  closeSudoSessions,
  confirmSudoUse,
  isSudoScope,
  isTrashRestorable,
  permanentDeleteConfirmationMatches,
  purgeExpiredTrashedUsers,
  sudoStatusFromRow,
  type SudoAuthMethod,
} from "../sudo.js";
import type { RouteContext } from "./context.js";

/**
 * Sudo Mode endpoints + user trash endpoints (migration 0042).
 *
 * Contract:
 * - GET    /api/admin/sudo/status            current session's sudo state
 * - POST   /api/admin/sudo/open              fresh proof -> 10-minute sudo
 * - POST   /api/admin/sudo/close             explicit lock (idempotent)
 * - GET    /api/admin/users/trash            trashed accounts (admin only)
 * - POST   /api/admin/users/:id/restore      restore within 30 days
 * - DELETE /api/admin/users/:id/permanent    hard delete, trash only
 *
 * Opening sudo takes either an x-reauth-grant header bound to
 * purpose=admin + action=open_sudo (minted by POST /api/reauth with the
 * local password, by the Google reauth start/complete flow, or by the
 * passkey step-up start/complete flow; one contract for all three) or
 * the local password directly in the body when the admin has one.
 * Scope is fixed to 'user-management'; any other scope is refused
 * before a proof is spent.
 */

const sudoOpenSchema = z
  .object({
    scope: z.string().min(1).max(64).optional(),
    password: z.string().min(1).max(128).optional(),
  })
  .strict();

const sudoCloseSchema = z.object({ scope: z.string().min(1).max(64).optional() }).strict();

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

export function registerSudoTrashRoutes(app: FastifyInstance, ctx: RouteContext): void {
  async function sudoMethods(
    userId: string,
  ): Promise<{ password: boolean; google: boolean; passkey: boolean }> {
    const [rows, passkeys] = await Promise.all([
      ctx.pool.query<{ provider_id: string; has_password: boolean }>(
        `SELECT provider_id, password IS NOT NULL AS has_password
           FROM account WHERE user_id = $1`,
        [userId],
      ),
      ctx.pool.query(`SELECT 1 FROM passkey WHERE user_id = $1 LIMIT 1`, [userId]),
    ]);
    return {
      password: rows.rows.some((row) => row.provider_id === "credential" && row.has_password),
      google: rows.rows.some((row) => row.provider_id === "google"),
      passkey: passkeys.rowCount === 1,
    };
  }

  app.get("/api/admin/sudo/status", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const scope = (req.query as { scope?: unknown }).scope;
    if (scope !== undefined && !isSudoScope(scope)) {
      return deny(reply, 400, "invalid_sudo_scope");
    }
    const [row, methods] = await Promise.all([
      activeSudoSession(ctx.pool, identity),
      sudoMethods(identity.userId),
    ]);
    return { ...sudoStatusFromRow(row), ttlSeconds: SUDO_TTL_SECONDS, methods };
  });

  app.post("/api/admin/sudo/open", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = sudoOpenSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_sudo_request");
    if (parsed.data.scope !== undefined && !isSudoScope(parsed.data.scope)) {
      return deny(reply, 400, "invalid_sudo_scope");
    }
    const grant = String(req.headers["x-reauth-grant"] ?? "");
    if (grant && parsed.data.password) return deny(reply, 400, "ambiguous_reauth_proof");
    if (!grant && !parsed.data.password) return deny(reply, 403, "admin_reauth_required");
    const allowed = await consumeRateLimit(ctx.pool, `sudo-open:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");

    let authMethod: SudoAuthMethod;
    if (grant) {
      const consumed = await consumeReauthGrantDetailed(
        ctx.pool,
        identity.userId,
        grant,
        "admin",
        PRIVILEGED_REAUTH_TTL_SECONDS,
        undefined,
        { action: "open_sudo" },
      );
      if (!consumed) return deny(reply, 403, "admin_reauth_required");
      if (consumed.providerId === "google") authMethod = "google";
      else if (consumed.providerId === "passkey") authMethod = "passkey";
      else if (consumed.providerId === null) authMethod = "password";
      else return deny(reply, 403, "admin_reauth_required");
    } else {
      try {
        await ctx.auth.api.verifyPassword({
          body: { password: parsed.data.password as string },
          headers: fromNodeHeaders(req.headers),
        });
      } catch {
        await audit(ctx.pool, identity.userId, "sudo.open_failed", identity.userId, {
          scope: SUDO_SCOPE,
          authMethod: "password",
        });
        return deny(reply, 403, "reauth_failed");
      }
      authMethod = "password";
    }

    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `sudo:${identity.userId}:${identity.sessionId}`,
      ]);
      // The proof was fresh, but the actor/session must still be a
      // usable admin session at commit time.
      const actor = await client.query(
        `SELECT 1 FROM user_roles r
           JOIN "user" u ON u.id = r.user_id
           JOIN session s ON s.id = $2 AND s.user_id = u.id
          WHERE r.user_id = $1 AND r.role = 'admin'
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
          FOR SHARE OF r, u`,
        [identity.userId, identity.sessionId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      const existing = await client.query<{ expires_at: Date }>(
        `SELECT expires_at FROM sudo_sessions
          WHERE user_id = $1 AND session_id = $2 AND scope = $3 AND closed_at IS NULL
          FOR UPDATE`,
        [identity.userId, identity.sessionId, SUDO_SCOPE],
      );
      if (existing.rowCount) {
        const expired = new Date(existing.rows[0]!.expires_at).getTime() <= Date.now();
        await closeSudoSessions(client, {
          userId: identity.userId,
          sessionId: identity.sessionId,
          reason: expired ? "expired" : "replaced",
        });
      }
      const inserted = await client.query<{
        id: string;
        opened_at: Date;
        expires_at: Date;
      }>(
        `INSERT INTO sudo_sessions (user_id, session_id, scope, auth_method, expires_at)
         VALUES ($1, $2, $3, $4, now() + ($5 || ' seconds')::interval)
         RETURNING id, opened_at, expires_at`,
        [identity.userId, identity.sessionId, SUDO_SCOPE, authMethod, String(SUDO_TTL_SECONDS)],
      );
      const row = inserted.rows[0]!;
      await audit(client, identity.userId, "sudo.opened", identity.userId, {
        scope: SUDO_SCOPE,
        authMethod,
        expiresAt: new Date(row.expires_at).toISOString(),
      });
      await client.query("COMMIT");
      return {
        active: true,
        scope: SUDO_SCOPE,
        openedAt: row.opened_at,
        expiresAt: row.expires_at,
        remainingSeconds: SUDO_TTL_SECONDS,
        ttlSeconds: SUDO_TTL_SECONDS,
        authMethod,
        methods: await sudoMethods(identity.userId),
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/sudo/close", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = sudoCloseSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_sudo_request");
    if (parsed.data.scope !== undefined && !isSudoScope(parsed.data.scope)) {
      return deny(reply, 400, "invalid_sudo_scope");
    }
    // An already-expired row closes as expired, not as an explicit lock.
    const active = await activeSudoSession(ctx.pool, identity);
    const closed = active
      ? await closeSudoSessions(ctx.pool, {
          userId: identity.userId,
          sessionId: identity.sessionId,
          reason: "explicit",
        })
      : 0;
    return {
      ok: true,
      active: false,
      scope: SUDO_SCOPE,
      openedAt: null,
      expiresAt: null,
      remainingSeconds: 0,
      ttlSeconds: SUDO_TTL_SECONDS,
      authMethod: null,
      closed: closed > 0,
      methods: await sudoMethods(identity.userId),
    };
  });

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
    // Restoring an admin re-arms a privileged account: fresh bound
    // reauth always. Non-admin restores may ride sudo, or use a fresh
    // restore_user grant outside sudo.
    const authorization = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      {
        sudoEligible: !target.roles.includes("admin"),
        reauthAction: "restore_user",
        subjectId: id,
      },
    );
    if (!authorization) return deny(reply, 403, "admin_reauth_required");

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
      if (authorization.via === "sudo" && row.roles.includes("admin")) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_reauth_required");
      }
      if (
        !(await confirmSudoUse(client, identity, authorization, {
          operation: "restore_user",
          subjectId: id,
        }))
      ) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_reauth_required");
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
        authorization: authorization.via,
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
    // Sudo never substitutes here: a fresh permanent_delete_user grant
    // bound to this exact target is always required.
    const authorization = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      { sudoEligible: false, reauthAction: "permanent_delete_user", subjectId: id },
    );
    if (!authorization) return deny(reply, 403, "admin_reauth_required");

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

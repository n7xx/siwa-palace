import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PRIVILEGED_REAUTH_TTL_SECONDS } from "../auth.js";
import {
  audit,
  consumeRateLimit,
  consumeReauthGrant,
  deny,
  hashToken,
  newToken,
  requireAdmin,
  requireStaff,
} from "../identity.js";
import type { RouteContext } from "./context.js";

const INVITE_TTL_SECONDS = { staff: 72 * 3600, admin: 24 * 3600 } as const;

const invitationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["staff", "admin"]),
});

const roleRevokeSchema = z.object({
  userId: z.string().min(1).max(128),
  role: z.enum(["staff", "admin"]),
});

// Reservation state machine carried from the previous schema's transition guard.
export const RESERVATION_TRANSITIONS: Record<string, string[]> = {
  pending: ["awaiting_payment", "confirmed", "cancelled", "expired"],
  awaiting_payment: ["confirmed", "cancelled", "expired", "payment_failed"],
  confirmed: ["cancelled", "refund_pending"],
  payment_failed: ["pending", "cancelled"],
  refund_pending: ["refunded"],
  cancelled: [],
  expired: [],
  refunded: [],
};

export function registerAdminRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post("/api/admin/invitations", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = invitationSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_invitation");
    const allowed = await consumeRateLimit(ctx.pool, `invite-create:${identity.userId}`, 20, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const rawToken = newToken();
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `invite:${parsed.data.email}:${parsed.data.role}`,
      ]);
      const intended = await client.query<{ id: string }>(
        `SELECT id FROM "user" WHERE email = $1`,
        [parsed.data.email],
      );
      await client.query(
        `UPDATE invitations SET status = 'superseded', updated_at = now()
          WHERE email = $1 AND role = $2 AND status IN ('pending', 'suspended')`,
        [parsed.data.email, parsed.data.role],
      );
      const inserted = await client.query<{ id: string; expires_at: Date }>(
        `INSERT INTO invitations (email, role, token_hash, invited_by, intended_user_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' seconds')::interval)
         RETURNING id, expires_at`,
        [
          parsed.data.email,
          parsed.data.role,
          hashToken(rawToken),
          identity.userId,
          intended.rows[0]?.id ?? null,
          String(INVITE_TTL_SECONDS[parsed.data.role]),
        ],
      );
      await audit(client, identity.userId, "invitation.created", inserted.rows[0]?.id ?? null, {
        email: parsed.data.email,
        role: parsed.data.role,
      });
      await client.query("COMMIT");
      // The raw token is returned once to the inviting admin for delivery
      // through the (not yet integrated) email channel; only its hash is stored.
      return reply.code(201).send({
        id: inserted.rows[0]?.id,
        email: parsed.data.email,
        role: parsed.data.role,
        token: rawToken,
        expiresAt: inserted.rows[0]?.expires_at,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/invitations/:id/revoke", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const updated = await ctx.pool.query(
      `UPDATE invitations SET status = 'revoked', updated_at = now()
        WHERE id = $1 AND status IN ('pending', 'suspended') RETURNING id`,
      [id],
    );
    if (!updated.rowCount) return deny(reply, 409, "invitation_not_revocable");
    await audit(ctx.pool, identity.userId, "invitation.revoked", id);
    return { ok: true };
  });

  app.post("/api/admin/roles/revoke", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = roleRevokeSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_role_revoke");
    const grant = String(req.headers["x-reauth-grant"] ?? "");
    if (
      !(await consumeReauthGrant(
        ctx.pool,
        identity.userId,
        grant,
        "admin",
        PRIVILEGED_REAUTH_TTL_SECONDS,
      ))
    ) {
      return deny(reply, 403, "admin_reauth_required");
    }
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(6002)`);
      // Recheck the actor's admin role inside the transaction (U07).
      const actor = await client.query(
        `SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin' FOR UPDATE`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      if (parsed.data.role === "admin") {
        const admins = await client.query<{ user_id: string }>(
          `SELECT user_id FROM user_roles WHERE role = 'admin' FOR UPDATE`,
        );
        if (admins.rows.length <= 1 && admins.rows[0]?.user_id === parsed.data.userId) {
          await audit(
            client,
            identity.userId,
            "role.revoke_rejected_last_admin",
            parsed.data.userId,
          );
          await client.query("COMMIT");
          return deny(reply, 409, "last_admin_protected");
        }
      }
      const deleted = await client.query(
        `DELETE FROM user_roles WHERE user_id = $1 AND role = $2 RETURNING user_id`,
        [parsed.data.userId, parsed.data.role],
      );
      if (!deleted.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "role_not_found");
      }
      let suspended = 0;
      if (parsed.data.role === "admin") {
        const result = await client.query(
          `UPDATE invitations SET status = 'suspended', updated_at = now()
            WHERE invited_by = $1 AND role = 'admin' AND status = 'pending' RETURNING id`,
          [parsed.data.userId],
        );
        suspended = result.rowCount ?? 0;
      }
      await audit(client, identity.userId, "role.revoked", parsed.data.userId, {
        role: parsed.data.role,
        suspendedAdminInvitations: suspended,
      });
      await client.query("COMMIT");
      return { ok: true, suspendedAdminInvitations: suspended };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/users/:id/revoke-sessions", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const grant = String(req.headers["x-reauth-grant"] ?? "");
    if (
      !(await consumeReauthGrant(
        ctx.pool,
        identity.userId,
        grant,
        "admin",
        PRIVILEGED_REAUTH_TTL_SECONDS,
      ))
    ) {
      return deny(reply, 403, "admin_reauth_required");
    }
    const { id } = req.params as { id: string };
    const deleted = await ctx.pool.query(`DELETE FROM session WHERE user_id = $1`, [id]);
    await audit(ctx.pool, identity.userId, "admin.revoke_user_sessions", id, {
      revoked: deleted.rowCount,
    });
    return { ok: true, revoked: deleted.rowCount };
  });

  app.get("/api/admin/reservations", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const query = req.query as { status?: string; limit?: string };
    const limit = Math.min(Math.max(Number(query.limit ?? 50) || 50, 1), 50);
    const rows = query.status
      ? await ctx.pool.query(
          `SELECT * FROM reservations WHERE status = $1 ORDER BY check_in DESC LIMIT $2`,
          [query.status, limit],
        )
      : await ctx.pool.query(`SELECT * FROM reservations ORDER BY check_in DESC LIMIT $1`, [limit]);
    return { reservations: rows.rows };
  });

  app.patch("/api/admin/reservations/:id/status", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const body = req.body as { status?: unknown } | null;
    const next = typeof body?.status === "string" ? body.status : "";
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query<{ status: string }>(
        `SELECT status FROM reservations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!current.rows[0]) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      const from = current.rows[0].status;
      if (!(RESERVATION_TRANSITIONS[from] ?? []).includes(next)) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "invalid_status_transition");
      }
      await client.query(`UPDATE reservations SET status = $2, updated_at = now() WHERE id = $1`, [
        id,
        next,
      ]);
      await audit(client, identity.userId, "reservation.status_changed", id, { from, to: next });
      await client.query("COMMIT");
      return { ok: true, status: next };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/admin/contact-messages", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const rows = await ctx.pool.query(
      `SELECT id, name, email, phone, subject, message, status, created_at
         FROM contact_messages ORDER BY created_at DESC LIMIT 50`,
    );
    return { messages: rows.rows };
  });

  app.patch("/api/admin/contact-messages/:id/status", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const body = req.body as { status?: unknown } | null;
    if (body?.status !== "read" && body?.status !== "archived" && body?.status !== "new") {
      return deny(reply, 400, "invalid_status");
    }
    const updated = await ctx.pool.query(
      `UPDATE contact_messages SET status = $2, updated_at = now() WHERE id = $1 RETURNING id`,
      [id, body.status],
    );
    if (!updated.rowCount) return deny(reply, 404, "message_not_found");
    await audit(ctx.pool, identity.userId, "contact_message.status_changed", id, {
      status: body.status,
    });
    return { ok: true, status: body.status };
  });
}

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
import { RESERVATION_TRANSITIONS, enqueueReservationEmails } from "../booking.js";
import type { RouteContext } from "./context.js";
import { parsePagination } from "../pagination.js";

const INVITE_TTL_SECONDS = { staff: 72 * 3600, admin: 24 * 3600 } as const;

const invitationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["staff", "admin"]),
});

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

type InvitationDelivery =
  | { status: "sent"; providerMessageId: string }
  | { status: "manual"; reason: "not_configured" | "send_failed"; errorCode: string };

const roleRevokeSchema = z.object({
  userId: z.string().min(1).max(128),
  role: z.enum(["staff", "admin"]),
});

/**
 * Offset pagination for staff queues. Backward compatible: no query keeps
 * the historical first page of 50 and the same response keys; limit is
 * capped at 100 (the admin-crud page cap) and limit/offset/total/hasMore
 * are added alongside the rows so clients can page beyond 50.
 */
function queuePagination(query: { limit?: string; offset?: string }): {
  limit: number;
  offset: number;
} {
  return parsePagination(query);
}

// Reservation state machine: shared with the booking service
// (RESERVATION_TRANSITIONS in ../booking.ts, ported from the old schema).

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
    let invitation: { id: string; expires_at: Date };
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
      const row = inserted.rows[0];
      if (!row) throw new Error("invitation_insert_failed");
      invitation = row;
      await audit(client, identity.userId, "invitation.created", invitation.id, {
        email: parsed.data.email,
        role: parsed.data.role,
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    // Direct provider delivery, deliberately outside the transaction: the
    // raw token exists only in this request and in the email sent to the
    // invitee. The invitation id is the provider idempotency key. On any
    // failure (including an uncertain provider response) the same
    // invitation stays valid and the admin receives the one-time manual
    // link instead; provider internals are never exposed. Afterwards an
    // audit-only email_outbox row records the outcome (below) so the admin
    // email log and provider bounce lookup cover invitation mail too,
    // without ever storing the token or link.
    let delivery: InvitationDelivery;
    if (!ctx.outboxMailer.configured) {
      delivery = {
        status: "manual",
        reason: "not_configured",
        errorCode: "email_provider_not_configured",
      };
    } else {
      const expiresAt = new Date(invitation.expires_at).toISOString();
      const inviteUrl = `${ctx.config.appOrigin}/auth/invite?token=${encodeURIComponent(rawToken)}`;
      try {
        const sent = await ctx.outboxMailer.send({
          id: invitation.id,
          kind: "staff_invitation",
          to: parsed.data.email,
          ...(ctx.config.email?.from ? { from: ctx.config.email.from } : {}),
          subject: `Your Siwa Palace ${parsed.data.role} invitation`,
          text: [
            `You have been invited to join Siwa Palace as ${parsed.data.role}.`,
            "",
            `Accept your invitation: ${inviteUrl}`,
            "",
            `This single-use link expires at ${expiresAt}. Sign in with this verified email address to accept it.`,
            "",
            "If you did not expect this invitation, ignore this email.",
            "",
            "Siwa Palace",
          ].join("\n"),
          html: [
            `<p>You have been invited to join Siwa Palace as ${parsed.data.role}.</p>`,
            `<p><a href="${escapeHtml(inviteUrl)}">Accept your invitation</a></p>`,
            `<p>This single-use link expires at ${escapeHtml(expiresAt)}. Sign in with this verified email address to accept it.</p>`,
            "<p>If you did not expect this invitation, ignore this email.</p>",
            "<p>Siwa Palace</p>",
          ].join(""),
        });
        delivery = { status: "sent", providerMessageId: sent.providerMessageId };
      } catch (error) {
        // Only a sanitized machine code is kept for the audit row; provider
        // error bodies may echo request details and are never persisted.
        delivery = {
          status: "manual",
          reason: "send_failed",
          errorCode:
            error instanceof Error && /^[a-z0-9_]+$/.test(error.message)
              ? error.message
              : "send_failed",
        };
      }
    }
    // Audit-only outbox row, mirroring direct auth mail: staff_invitation
    // is not a dispatchable kind (no token/link is stored, so flush can
    // never claim it and retry refuses it), but the provider message id
    // lets bounce/complaint webhooks match and the admin email log shows
    // the true outcome. One row per invitation via the dedupe key.
    await ctx.pool.query(
      `INSERT INTO email_outbox
         (kind, dedupe_key, to_email, payload, status, attempts, last_error,
          provider_message_id, sent_at)
       VALUES ('staff_invitation', $1, $2, $3, $4, $5, $6, $7,
               CASE WHEN $4 = 'sent' THEN now() ELSE NULL END)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        `staff_invitation:${invitation.id}`,
        parsed.data.email,
        JSON.stringify({
          note: "direct_provider_token_not_stored",
          invitation_id: invitation.id,
          role: parsed.data.role,
        }),
        delivery.status === "sent"
          ? "sent"
          : delivery.reason === "not_configured"
            ? "skipped"
            : "failed",
        delivery.status === "manual" && delivery.reason === "not_configured" ? 0 : 1,
        delivery.status === "sent" ? "" : delivery.errorCode,
        delivery.status === "sent" ? delivery.providerMessageId : null,
      ],
    );
    await audit(
      ctx.pool,
      identity.userId,
      delivery.status === "sent" ? "invitation.email_sent" : "invitation.email_manual_fallback",
      invitation.id,
      {
        email: parsed.data.email,
        role: parsed.data.role,
        ...(delivery.status === "manual"
          ? { reason: delivery.reason }
          : { providerMessageId: delivery.providerMessageId }),
      },
    );
    return reply.code(201).send({
      id: invitation.id,
      email: parsed.data.email,
      role: parsed.data.role,
      // The raw token is exposed to the admin only when email delivery did
      // not succeed and manual delivery is the honest fallback.
      ...(delivery.status === "manual" ? { token: rawToken } : {}),
      delivery:
        delivery.status === "sent"
          ? { status: "sent" as const }
          : { status: "manual" as const, reason: delivery.reason },
      expiresAt: invitation.expires_at,
    });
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
    const query = req.query as { status?: string; limit?: string; offset?: string };
    const { limit, offset } = queuePagination(query);
    // Deterministic order (check_in, then created_at, then id) so offset
    // pages cannot repeat or skip rows that share a check-in date.
    const where = query.status ? "WHERE status = $1" : "";
    const filterParams = query.status ? [query.status] : [];
    const [rows, counted] = await Promise.all([
      ctx.pool.query(
        `SELECT * FROM reservations ${where}
          ORDER BY check_in DESC, created_at DESC, id DESC
          LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}`,
        [...filterParams, limit, offset],
      ),
      ctx.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM reservations ${where}`,
        filterParams,
      ),
    ]);
    const total = counted.rows[0]?.total ?? 0;
    return {
      reservations: rows.rows,
      limit,
      offset,
      total,
      hasMore: offset + rows.rows.length < total,
    };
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
      const current = await client.query<{
        status: string;
        reference: string;
        category_id: string;
        check_in: string;
        check_out: string;
        nights: number;
        rooms: number;
        adults: number;
        children: number;
        guest_name: string;
        guest_email: string;
        price: { totalMinor?: unknown; currency?: string };
        source: string;
      }>(
        `SELECT status, reference, category_id, check_in::text AS check_in,
                check_out::text AS check_out, nights, rooms, adults, children,
                guest_name, guest_email, price, source
           FROM reservations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      const from = row.status;
      // Same-status is an idempotent no-op, as in the old transition guard.
      if (from === next) {
        await client.query("COMMIT");
        return { ok: true, status: next, replay: true };
      }
      if (!(RESERVATION_TRANSITIONS[from] ?? []).includes(next)) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "invalid_status_transition");
      }
      await client.query(`UPDATE reservations SET status = $2, updated_at = now() WHERE id = $1`, [
        id,
        next,
      ]);
      await audit(client, identity.userId, "reservation.status_changed", id, { from, to: next });
      // Guest notification intents, mirroring the old email trigger: a
      // pending request turned down by staff is a rejection, any other
      // staff cancellation is a cancellation.
      if (next === "confirmed" || next === "cancelled") {
        const category = await client.query<{ name: unknown }>(
          `SELECT name FROM room_categories WHERE id = $1`,
          [row.category_id],
        );
        const kind =
          next === "confirmed"
            ? "confirmed"
            : ["pending", "awaiting_payment", "payment_failed"].includes(from)
              ? "rejected"
              : "cancelled";
        await enqueueReservationEmails(client, kind, {
          id,
          reference: row.reference,
          guestName: row.guest_name,
          guestEmail: row.guest_email,
          roomName: category.rows[0]?.name ?? {},
          checkIn: row.check_in,
          checkOut: row.check_out,
          nights: row.nights,
          adults: row.adults,
          children: row.children,
          rooms: row.rooms,
          status: next,
          totalMinor: row.price?.totalMinor ?? null,
          currency: row.price?.currency ?? "EGP",
          source: row.source,
        });
      }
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
    const query = req.query as { status?: string; limit?: string; offset?: string };
    const { limit, offset } = queuePagination(query);
    const where = query.status ? "WHERE status = $1" : "";
    const filterParams = query.status ? [query.status] : [];
    const [rows, counted] = await Promise.all([
      ctx.pool.query(
        `SELECT id, name, email, phone, subject, message, status, created_at
           FROM contact_messages ${where}
          ORDER BY created_at DESC, id DESC
          LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}`,
        [...filterParams, limit, offset],
      ),
      ctx.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM contact_messages ${where}`,
        filterParams,
      ),
    ]);
    const total = counted.rows[0]?.total ?? 0;
    return {
      messages: rows.rows,
      limit,
      offset,
      total,
      hasMore: offset + rows.rows.length < total,
    };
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

  app.delete("/api/admin/contact-messages/:id", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const deleted = await ctx.pool.query(`DELETE FROM contact_messages WHERE id = $1`, [id]);
    if (!deleted.rowCount) return deny(reply, 404, "message_not_found");
    await audit(ctx.pool, identity.userId, "contact_message.deleted", id, {});
    return { ok: true };
  });
}

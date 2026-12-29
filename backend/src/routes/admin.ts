import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { deriveAccountStatus } from "../account-status.js";
import {
  audit,
  consumeRateLimit,
  deleteUnusedReauthProofs,
  deny,
  hashToken,
  newToken,
  requireAdmin,
  requireDashboardRead,
  requireStaff,
  type Identity,
} from "../identity.js";
import { RESERVATION_TRANSITIONS, enqueueReservationEmails } from "../booking.js";
import {
  USER_TRASH_RETENTION_DAYS,
  authorizeUserManagement,
  closeLegacySudoSessions,
} from "../user-trash.js";
import type { RouteContext } from "./context.js";
import { parsePagination } from "../pagination.js";
import { fieldDetail, isUuid } from "../validation.js";
import { confirmationDueMinor, ledgerTotals } from "../payments.js";
import { renderBrandedEmail } from "../email-design.js";
import { isTranslateLang, translateText, type TranslateLang } from "../translate.js";
import {
  sameTabReceipt,
  tabReceiptNetMinor,
  validateTabReceiptAllocations,
} from "../tab-ledger.js";

const INVITE_TTL_SECONDS = { viewer: 72 * 3600, staff: 72 * 3600, admin: 24 * 3600 } as const;

const invitationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["viewer", "staff", "admin"]),
});

type InvitationDelivery =
  | { status: "sent"; providerMessageId: string }
  | { status: "manual"; reason: "not_configured" | "send_failed"; errorCode: string };

const roleRevokeSchema = z.object({
  userId: z.string().min(1).max(128),
  role: z.enum(["viewer", "staff", "admin"]),
});

const tabPaymentLinkSchema = z
  .object({
    url: z.string().trim().min(12).max(2048),
    resend: z.boolean().default(false),
  })
  .strict();

const TAB_PAYMENT_HOSTS = new Set(
  (
    process.env.TAB_PAYMENT_LINK_HOSTS ??
    "tab.travel,account.tab.travel,book.tab.travel,checkout.tab.travel"
  )
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
);

export function validTabPaymentUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (
      ![...TAB_PAYMENT_HOSTS].some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

const tabPaymentSchema = z
  .object({
    tabReference: z.string().trim().min(1).max(128),
    amountMinor: z.number().int().positive().max(100_000_000),
    currency: z.literal("USD"),
    baseAmountMinor: z.number().int().positive().max(1_000_000_000),
    exchangeRate: z.number().positive().max(1_000_000),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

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

const tabReceiptSchema = z
  .object({
    receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    grossAmountMinor: z.number().int().positive().max(100_000_000),
    feeAmountMinor: z.number().int().min(0).max(100_000_000).default(0),
    externalReference: z.string().trim().min(1).max(128),
    note: z.string().trim().max(500).default(""),
    allocations: z
      .array(
        z
          .object({
            paymentId: z.string().trim().min(1).max(128),
            amountMinor: z.number().int().positive().max(100_000_000),
          })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict()
  .refine((value) => value.feeAmountMinor <= value.grossAmountMinor, {
    message: "fee_exceeds_gross",
  });

const tabReceiptVoidSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

const translateSchema = z
  .object({
    text: z.string().trim().min(1).max(20_000),
    source: z.string().refine(isTranslateLang),
    targets: z.array(z.string().refine(isTranslateLang)).min(1).max(42),
  })
  .strict();

type InvitationRecord = {
  id: string;
  email: string;
  role: "viewer" | "staff" | "admin";
  expires_at: Date;
};

export function registerAdminRoutes(app: FastifyInstance, ctx: RouteContext): void {
  /**
   * Deliver one invitation email for this environment only. The link is
   * built from the backend's validated APP_ORIGIN (staging and production
   * origins are pinned separately in config/compose), never from a request
   * header or a copied cross-environment value. The raw token exists only
   * in this request and the email/manual fallback; audit/outbox rows store
   * no token or link.
   */
  async function deliverInvitation(
    actorId: string,
    invitation: InvitationRecord,
    rawToken: string,
    resend: boolean,
  ): Promise<InvitationDelivery> {
    const deliveryId = resend ? `${invitation.id}:resend:${newToken()}` : invitation.id;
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
          id: deliveryId,
          kind: "staff_invitation",
          to: invitation.email,
          ...(ctx.config.email?.from ? { from: ctx.config.email.from } : {}),
          subject: `Your Siwa Palace ${invitation.role} invitation`,
          ...renderBrandedEmail({
            preheader: `You have been invited to join Siwa Palace as ${invitation.role}.`,
            eyebrow: "Owner workspace invitation",
            title: "Join the Siwa Palace team",
            paragraphs: [
              `You have been invited to join Siwa Palace as ${invitation.role}. Accept the invitation, then sign in with this verified email address.`,
            ],
            arabicParagraph:
              "تمت دعوتك للانضمام إلى فريق سيوه بالاس. اقبل الدعوة ثم سجل الدخول بعنوان البريد الإلكتروني الموثق هذا.",
            details: [
              { label: "Role", value: invitation.role },
              { label: "Invitation expires", value: expiresAt },
            ],
            cta: { label: "Accept your invitation", url: inviteUrl },
            note: "This single-use link is personal to you. If you did not expect this invitation, ignore this email.",
            siteUrl: ctx.config.appOrigin,
          }),
        });
        delivery = { status: "sent", providerMessageId: sent.providerMessageId };
      } catch (error) {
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
    await ctx.pool.query(
      `INSERT INTO email_outbox
         (kind, dedupe_key, to_email, payload, status, attempts, last_error,
          provider_message_id, sent_at)
       VALUES ('staff_invitation', $1, $2, $3, $4, $5, $6, $7,
               CASE WHEN $4 = 'sent' THEN now() ELSE NULL END)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        `staff_invitation:${deliveryId}`,
        invitation.email,
        JSON.stringify({
          note: "direct_provider_token_not_stored",
          invitation_id: invitation.id,
          role: invitation.role,
          environment: ctx.config.appEnv,
          origin: ctx.config.appOrigin,
          resent: resend,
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
      actorId,
      delivery.status === "sent"
        ? resend
          ? "invitation.email_resent"
          : "invitation.email_sent"
        : resend
          ? "invitation.resend_manual_fallback"
          : "invitation.email_manual_fallback",
      invitation.id,
      {
        email: invitation.email,
        role: invitation.role,
        environment: ctx.config.appEnv,
        origin: ctx.config.appOrigin,
        ...(delivery.status === "manual"
          ? { reason: delivery.reason }
          : { providerMessageId: delivery.providerMessageId }),
      },
    );
    return delivery;
  }

  function invitationResponse(
    invitation: InvitationRecord,
    rawToken: string,
    delivery: InvitationDelivery,
  ) {
    return {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      environment: ctx.config.appEnv,
      origin: ctx.config.appOrigin,
      ...(delivery.status === "manual"
        ? {
            token: rawToken,
            inviteUrl: `${ctx.config.appOrigin}/auth/invite?token=${encodeURIComponent(rawToken)}`,
          }
        : {}),
      delivery:
        delivery.status === "sent"
          ? { status: "sent" as const }
          : { status: "manual" as const, reason: delivery.reason },
      expiresAt: invitation.expires_at,
    };
  }

  /**
   * Re-issue one pending invitation in this environment: rotate the token
   * (the old link stops working), extend expiry, then deliver a fresh
   * email on this environment's origin. Suspended/accepted/revoked rows
   * are never resent. Re-issuing an ADMIN invitation spends a fresh
   * create_user password grant inside the transaction (0044: inviting
   * an admin is creating a privileged account, same proof as direct
   * creation); the bulk resend skips admin rows entirely so one bulk
   * action can never re-arm an admin invite without that proof.
   * Returns null when not pending, "reauth_required" when the admin
   * grant is missing/invalid.
   */
  async function resendInvitation(identity: Identity, id: string, grant: string) {
    const actorId = identity.userId;
    const rawToken = newToken();
    const client = await ctx.pool.connect();
    let invitation: InvitationRecord | null = null;
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`invite-resend:${id}`]);
      const current = await client.query<InvitationRecord>(
        `SELECT id, email, role, expires_at FROM invitations
          WHERE id = $1 AND status = 'pending' FOR UPDATE`,
        [id],
      );
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return null;
      }
      if (row.role === "admin") {
        const authorized = await authorizeUserManagement(client, identity, grant, {
          reauthAction: "create_user",
          subjectId: null,
        });
        if (!authorized) {
          await client.query("ROLLBACK");
          return "reauth_required" as const;
        }
      }
      const intended = await client.query<{ id: string }>(
        `SELECT id FROM "user" WHERE lower(trim(email)) = lower(trim($1)) ORDER BY created_at ASC LIMIT 1`,
        [row.email],
      );
      const updated = await client.query<InvitationRecord>(
        `UPDATE invitations
            SET token_hash = $2, invited_by = $3, intended_user_id = $4,
                expires_at = now() + ($5 || ' seconds')::interval,
                updated_at = now()
          WHERE id = $1 AND status = 'pending'
          RETURNING id, email, role, expires_at`,
        [
          id,
          hashToken(rawToken),
          actorId,
          intended.rows[0]?.id ?? null,
          String(INVITE_TTL_SECONDS[row.role]),
        ],
      );
      invitation = updated.rows[0] ?? null;
      if (!invitation) {
        await client.query("ROLLBACK");
        return null;
      }
      await audit(client, actorId, "invitation.resent", invitation.id, {
        email: invitation.email,
        role: invitation.role,
        environment: ctx.config.appEnv,
        origin: ctx.config.appOrigin,
        ...(invitation.role === "admin" ? { authorization: "reauth" } : {}),
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    const delivery = await deliverInvitation(actorId, invitation, rawToken, true);
    return invitationResponse(invitation, rawToken, delivery);
  }

  /**
   * Automatic translation of owner-entered text into every other website
   * language. Staff/admin only: the browser CSP blocks calling Google
   * directly, so the backend proxies it (see ../translate.ts). The text
   * is never stored or audited; only the translations return.
   */
  app.post("/api/admin/translate", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = translateSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_translation_request");
    const targets = [...new Set(parsed.data.targets)].filter(
      (code) => code !== parsed.data.source,
    ) as TranslateLang[];
    if (!targets.length) return deny(reply, 400, "invalid_translation_request");
    const allowed = await consumeRateLimit(ctx.pool, `translate:${identity.userId}`, 60, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const result = await translateText(
      parsed.data.text,
      parsed.data.source as TranslateLang,
      targets,
    );
    return reply.send(result);
  });

  app.post("/api/admin/invitations", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = invitationSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_invitation");
    // Reserved .invalid addresses are internal username identifiers, never
    // mailboxes an invitation can be delivered to or accepted from.
    if (parsed.data.email.endsWith(".invalid")) {
      return deny(reply, 400, "invalid_invitation", fieldDetail("email", "reserved_email_domain"));
    }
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
      const intended = await client.query<{ id: string; deleted_at: Date | null }>(
        `SELECT id, deleted_at FROM "user" WHERE lower(trim(email)) = lower(trim($1)) ORDER BY created_at ASC LIMIT 1`,
        [parsed.data.email],
      );
      if (intended.rows[0]?.deleted_at) {
        // Email reuse is blocked while the account sits in trash; the
        // identifier frees only on restore (same account) or purge.
        await client.query("ROLLBACK");
        return deny(reply, 409, "user_in_trash", fieldDetail("email", "identifier_in_trash"));
      }
      if (parsed.data.role === "admin") {
        // Inviting an admin creates a privileged account: same fresh
        // create_user password grant as direct team creation (0044),
        // spent inside this transaction after validation so a refused
        // invitation does not burn the proof.
        const authorized = await authorizeUserManagement(
          client,
          identity,
          String(req.headers["x-reauth-grant"] ?? ""),
          { reauthAction: "create_user", subjectId: null },
        );
        if (!authorized) {
          await client.query("ROLLBACK");
          return deny(reply, 403, "admin_reauth_required");
        }
      }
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
        ...(parsed.data.role === "admin" ? { authorization: "reauth" } : {}),
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    const delivery = await deliverInvitation(
      identity.userId,
      { ...invitation, email: parsed.data.email, role: parsed.data.role },
      rawToken,
      false,
    );
    return reply
      .code(201)
      .send(
        invitationResponse(
          { ...invitation, email: parsed.data.email, role: parsed.data.role },
          rawToken,
          delivery,
        ),
      );
  });

  app.post("/api/admin/invitations/resend-pending", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const allowed = await consumeRateLimit(
      ctx.pool,
      `invite-resend-pending:${identity.userId}`,
      5,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const lockClient = await ctx.pool.connect();
    try {
      const locked = await lockClient.query<{ locked: boolean }>(
        `SELECT pg_try_advisory_lock(hashtext('invite-resend-pending')) AS locked`,
      );
      if (!locked.rows[0]?.locked) return deny(reply, 409, "invitation_resend_in_progress");
      try {
        // Admin invitations are skipped here: re-issuing one needs
        // its own fresh create_user grant via the single resend.
        const pending = await ctx.pool.query<{ id: string }>(
          `SELECT id FROM invitations WHERE status = 'pending' AND role <> 'admin'
            ORDER BY created_at ASC, id ASC LIMIT 100`,
        );
        const counted = await ctx.pool.query<{ total: number; admin_total: number }>(
          `SELECT count(*)::int AS total,
                  count(*) FILTER (WHERE role = 'admin')::int AS admin_total
             FROM invitations WHERE status = 'pending'`,
        );
        const results = [];
        for (const row of pending.rows) {
          const resent = await resendInvitation(identity, row.id, "");
          if (resent && resent !== "reauth_required") results.push(resent);
        }
        const totalPending = counted.rows[0]?.total ?? results.length;
        return {
          ok: true,
          environment: ctx.config.appEnv,
          origin: ctx.config.appOrigin,
          totalPending,
          resent: results.length,
          sent: results.filter((r) => r.delivery.status === "sent").length,
          manual: results.filter((r) => r.delivery.status === "manual").length,
          skippedAdmin: counted.rows[0]?.admin_total ?? 0,
          remaining: Math.max(totalPending - results.length, 0),
          results,
        };
      } finally {
        await lockClient
          .query(`SELECT pg_advisory_unlock(hashtext('invite-resend-pending'))`)
          .catch(() => undefined);
      }
    } finally {
      lockClient.release();
    }
  });

  app.post("/api/admin/invitations/:id/resend", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 400, "invalid_id", fieldDetail("id", "invalid_uuid"));
    const allowed = await consumeRateLimit(ctx.pool, `invite-resend:${identity.userId}`, 20, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const resent = await resendInvitation(
      identity,
      id,
      String(req.headers["x-reauth-grant"] ?? ""),
    );
    if (resent === "reauth_required") return deny(reply, 403, "admin_reauth_required");
    if (!resent) return deny(reply, 409, "invitation_not_pending");
    return resent;
  });

  app.post("/api/admin/invitations/:id/revoke", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 400, "invalid_id", fieldDetail("id", "invalid_uuid"));
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query(
        `UPDATE invitations SET status = 'revoked', updated_at = now()
          WHERE id = $1 AND status IN ('pending', 'suspended') RETURNING id`,
        [id],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "invitation_not_revocable");
      }
      await audit(client, identity.userId, "invitation.revoked", id);
      await client.query("COMMIT");
      return { ok: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/roles/revoke", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = roleRevokeSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_role_revoke");
    const preTarget = await ctx.pool.query<{ deleted_at: Date | null; roles: string[] }>(
      `SELECT u.deleted_at,
              COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
         FROM "user" u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.id = $1 GROUP BY u.id`,
      [parsed.data.userId],
    );
    if (!preTarget.rowCount) return deny(reply, 404, "user_not_found");
    if (preTarget.rows[0]!.deleted_at) return deny(reply, 409, "user_in_trash");
    // Every role revocation spends a fresh revoke_role grant bound
    // to the target and this session (0044, no sudo shortcut).
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      {
        reauthAction: "revoke_role",
        subjectId: parsed.data.userId,
      },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(6002)`);
      // Recheck the actor inside the transaction (U07): still an admin
      // and not disabled by a concurrent action (#61).
      const actor = await client.query(
        `SELECT 1 FROM user_roles r JOIN "user" u ON u.id = r.user_id
          WHERE r.user_id = $1 AND r.role = 'admin'
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
          FOR UPDATE OF r, u`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      await client.query(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, [parsed.data.userId]);
      const targetState = await client.query<{ deleted_at: Date | null; roles: string[] }>(
        `SELECT u.deleted_at,
                COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                  FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
           FROM "user" u LEFT JOIN user_roles r ON r.user_id = u.id
          WHERE u.id = $1 GROUP BY u.id`,
        [parsed.data.userId],
      );
      if (!targetState.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "user_not_found");
      }
      if (targetState.rows[0]!.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "user_in_trash");
      }
      if (parsed.data.role === "admin") {
        // A disabled admin cannot sign in (#61), so only enabled admins
        // count toward keeping one usable admin account.
        const admins = await client.query<{ user_id: string }>(
          `SELECT r.user_id FROM user_roles r JOIN "user" u ON u.id = r.user_id
            WHERE r.role = 'admin' AND u.disabled_at IS NULL AND u.deleted_at IS NULL
            FOR UPDATE OF r, u`,
        );
        if (
          admins.rows.length <= 1 &&
          admins.rows.some((row) => row.user_id === parsed.data.userId)
        ) {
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
        // Losing the admin role closes any legacy sudo row and
        // deletes unused reauth proofs the target held.
        await closeLegacySudoSessions(client, {
          userId: parsed.data.userId,
          reason: "role_revoked",
          actorId: identity.userId,
        });
        await deleteUnusedReauthProofs(client, parsed.data.userId);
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
        authorization: "reauth",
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
    const { id } = req.params as { id: string };
    // Bound like every other user-management operation (0044): a
    // generic admin grant no longer spends here.
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      { reauthAction: "revoke_sessions", subjectId: id },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await closeLegacySudoSessions(client, {
        userId: id,
        reason: "session_revocation",
        actorId: identity.userId,
      });
      await deleteUnusedReauthProofs(client, id);
      const deleted = await client.query(`DELETE FROM session WHERE user_id = $1`, [id]);
      await audit(client, identity.userId, "admin.revoke_user_sessions", id, {
        revoked: deleted.rowCount,
        authorization: "reauth",
      });
      await client.query("COMMIT");
      return { ok: true, revoked: deleted.rowCount };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // Disable / re-enable a user account (#61). Admin-only; every
  // target needs a fresh bound password grant. Disabling preserves the
  // account, roles, profile and reservation history; it only blocks new
  // sessions (auth.ts session-create hook), deletes every live session
  // and unused reauth grant in the same transaction, and is re-checked
  // per request in currentIdentity. Re-enabling clears the flag and
  // restores nothing else: the person signs in fresh.
  const setAccountDisabled = async (
    req: FastifyRequest,
    reply: FastifyReply,
    disabled: boolean,
  ) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (disabled && id === identity.userId) return deny(reply, 409, "cannot_disable_self");
    const preTarget = await ctx.pool.query<{ deleted_at: Date | null; roles: string[] }>(
      `SELECT u.deleted_at,
              COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
         FROM "user" u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.id = $1 GROUP BY u.id`,
      [id],
    );
    if (!preTarget.rowCount) return deny(reply, 404, "user_not_found");
    if (preTarget.rows[0]!.deleted_at) return deny(reply, 409, "user_in_trash");
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      {
        reauthAction: disabled ? "disable_user" : "enable_user",
        subjectId: id,
      },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize with role revocation so the last-enabled-admin check
      // below cannot race a concurrent revoke/disable.
      await client.query(`SELECT pg_advisory_xact_lock(6002)`);
      // Recheck the actor inside the transaction: still an admin, and
      // not disabled by a concurrent action after the guard ran.
      const actor = await client.query(
        `SELECT 1 FROM user_roles r JOIN "user" u ON u.id = r.user_id
          WHERE r.user_id = $1 AND r.role = 'admin'
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
          FOR UPDATE OF r, u`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      const target = await client.query<{
        id: string;
        email: string;
        email_verified: boolean;
        disabled_at: Date | null;
        deleted_at: Date | null;
        username: string | null;
        credential_kind: string | null;
        must_change_password: boolean;
      }>(
        `SELECT u.id, u.email, u.email_verified, u.disabled_at, u.deleted_at,
                tc.username, tc.credential_kind,
                COALESCE(tc.must_change_password, false) AS must_change_password
           FROM "user" u LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1 FOR UPDATE OF u`,
        [id],
      );
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "user_not_found");
      }
      const row = target.rows[0]!;
      if (row.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "user_in_trash");
      }
      const roles = await client.query<{ role: string }>(
        "SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role FOR UPDATE",
        [id],
      );
      const roleList = roles.rows.map((r) => r.role);
      if (disabled && roleList.includes("admin") && !row.disabled_at) {
        const enabledAdmins = await client.query<{ user_id: string }>(
          `SELECT r.user_id FROM user_roles r JOIN "user" u ON u.id = r.user_id
            WHERE r.role = 'admin' AND u.disabled_at IS NULL AND u.deleted_at IS NULL
            FOR UPDATE OF r, u`,
        );
        if (enabledAdmins.rows.length <= 1) {
          await audit(client, identity.userId, "admin.disable_user_rejected_last_admin", id, {
            roles: roleList,
          });
          await client.query("COMMIT");
          return deny(reply, 409, "last_admin_protected");
        }
      }
      const changed = disabled ? !row.disabled_at : Boolean(row.disabled_at);
      let revokedSessions = 0;
      if (disabled) {
        await client.query(
          `UPDATE "user"
              SET disabled_at = COALESCE(disabled_at, now()),
                  disabled_by = CASE WHEN disabled_at IS NULL THEN $2 ELSE disabled_by END,
                  updated_at = now()
            WHERE id = $1`,
          [id, identity.userId],
        );
        await closeLegacySudoSessions(client, {
          userId: id,
          reason: "account_disabled",
          actorId: identity.userId,
        });
        const sessions = await client.query(`DELETE FROM session WHERE user_id = $1`, [id]);
        revokedSessions = sessions.rowCount ?? 0;
        await deleteUnusedReauthProofs(client, id);
      } else {
        await client.query(
          `UPDATE "user" SET disabled_at = NULL, disabled_by = NULL, updated_at = now()
            WHERE id = $1`,
          [id],
        );
      }
      const accountStatus = deriveAccountStatus({
        disabledAt: disabled ? new Date() : null,
        mustChangePassword: row.must_change_password,
        emailVerified: row.email_verified,
        hasTeamCredential: row.credential_kind !== null,
      });
      await audit(
        client,
        identity.userId,
        disabled ? "admin.disable_user" : "admin.enable_user",
        id,
        {
          // Username accounts audit by username; the reserved .invalid
          // identifier is not a contact email and stays out of the log.
          ...(row.credential_kind === "username"
            ? { username: row.username }
            : { email: row.email }),
          roles: roleList,
          changed,
          ...(disabled ? { revokedSessions } : {}),
          accountStatus,
          authorization: "reauth",
        },
      );
      await client.query("COMMIT");
      return { ok: true, id, accountStatus, changed, revokedSessions };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };

  app.post("/api/admin/users/:id/disable", async (req, reply) =>
    setAccountDisabled(req, reply, true),
  );
  app.post("/api/admin/users/:id/enable", async (req, reply) =>
    setAccountDisabled(req, reply, false),
  );

  // Everyday delete = soft delete into the 30-day trash (0042). The
  // account is disabled immediately, sessions and unused reauth proofs
  // are revoked, ordinary lists hide it, and login stays blocked.
  // Non-admin targets need a fresh delete_user grant; trashing
  // another admin needs a fresh delete_admin_user grant bound to
  // that admin. Hard deletion lives only on
  // DELETE /api/admin/users/:id/permanent (routes/user-trash.ts).
  app.delete("/api/admin/users/:id", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (id === identity.userId) return deny(reply, 409, "cannot_delete_self");
    const preTarget = await ctx.pool.query<{ deleted_at: Date | null; roles: string[] }>(
      `SELECT u.deleted_at,
              COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
         FROM "user" u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.id = $1 GROUP BY u.id`,
      [id],
    );
    if (!preTarget.rowCount) return deny(reply, 404, "user_not_found");
    if (preTarget.rows[0]!.deleted_at) return deny(reply, 409, "user_already_in_trash");
    const targetIsAdmin = preTarget.rows[0]!.roles.includes("admin");
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      {
        reauthAction: targetIsAdmin ? "delete_admin_user" : "delete_user",
        subjectId: id,
      },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize with disable/revoke so the last-enabled-admin check
      // below cannot race a concurrent disable (#61).
      await client.query(`SELECT pg_advisory_xact_lock(6002)`);
      const actor = await client.query(
        `SELECT 1 FROM user_roles r JOIN "user" u ON u.id = r.user_id
          WHERE r.user_id = $1 AND r.role = 'admin'
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
          FOR UPDATE OF r, u`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      const target = await client.query<{
        id: string;
        email: string;
        name: string;
        disabled_at: Date | null;
        disabled_by: string | null;
        deleted_at: Date | null;
        username: string | null;
        credential_kind: string | null;
      }>(
        `SELECT u.id, u.email, u.name, u.disabled_at, u.disabled_by, u.deleted_at,
                tc.username, tc.credential_kind
           FROM "user" u LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1 FOR UPDATE OF u`,
        [id],
      );
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "user_not_found");
      }
      const row = target.rows[0]!;
      if (row.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "user_already_in_trash");
      }
      const roles = await client.query<{ role: string }>(
        "SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role FOR UPDATE",
        [id],
      );
      const roleList = roles.rows.map((r) => r.role);
      if (!targetIsAdmin && roleList.includes("admin")) {
        // The target became an admin after the pre-read that chose
        // delete_user; that grant must never trash an admin. The
        // grant is already spent (fail-closed); a fresh
        // delete_admin_user confirmation is required.
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_reauth_required");
      }
      if (roleList.includes("admin") && !row.disabled_at) {
        // Only usable admins count: trashing the last enabled admin
        // while another admin sits disabled/trashed would lock the
        // dashboard. Trashing a disabled admin is fine while the
        // actor remains a usable admin.
        const admins = await client.query(
          `SELECT r.user_id FROM user_roles r JOIN "user" u ON u.id = r.user_id
            WHERE r.role = 'admin' AND u.disabled_at IS NULL AND u.deleted_at IS NULL
            FOR UPDATE OF r, u`,
        );
        if ((admins.rowCount ?? 0) <= 1) {
          await audit(client, identity.userId, "admin.delete_user_rejected_last_admin", id, {
            roles: roleList,
          });
          await client.query("COMMIT");
          return deny(reply, 409, "last_admin");
        }
      }
      const trashed = await client.query<{ deleted_at: Date; purge_after: Date }>(
        `UPDATE "user"
            SET pre_trash_disabled_at = disabled_at,
                pre_trash_disabled_by = disabled_by,
                disabled_at = COALESCE(disabled_at, now()),
                disabled_by = CASE WHEN disabled_at IS NULL THEN $2 ELSE disabled_by END,
                deleted_at = now(),
                deleted_by = $2,
                purge_after = now() + ($3 || ' days')::interval,
                updated_at = now()
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING deleted_at, purge_after`,
        [id, identity.userId, String(USER_TRASH_RETENTION_DAYS)],
      );
      if (!trashed.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "user_already_in_trash");
      }
      await closeLegacySudoSessions(client, {
        userId: id,
        reason: "account_trashed",
        actorId: identity.userId,
      });
      const sessions = await client.query(`DELETE FROM session WHERE user_id = $1`, [id]);
      await deleteUnusedReauthProofs(client, id);
      // Pending proofs for the trashed identity die with the trash
      // move: verification links, invitations to its email and email
      // changes must not resurrect or re-role it from the trash.
      await client.query(`DELETE FROM verification WHERE identifier = $1`, [row.email]);
      const invitations = await client.query(
        `UPDATE invitations SET status = 'revoked', updated_at = now()
          WHERE lower(email) = lower($1) AND status IN ('pending', 'suspended')
          RETURNING id`,
        [row.email],
      );
      await client.query(
        `UPDATE email_change_requests SET status = 'superseded'
          WHERE user_id = $1 AND status = 'pending'`,
        [id],
      );
      await audit(client, identity.userId, "admin.delete_user", id, {
        // Username accounts audit by username; the reserved .invalid
        // identifier is not a contact email and stays out of the log.
        ...(row.credential_kind === "username" ? { username: row.username } : { email: row.email }),
        roles: roleList,
        trashed: true,
        deletedAt: new Date(trashed.rows[0]!.deleted_at).toISOString(),
        purgeAfter: new Date(trashed.rows[0]!.purge_after).toISOString(),
        revokedSessions: sessions.rowCount ?? 0,
        revokedInvitations: invitations.rowCount ?? 0,
        authorization: "reauth",
      });
      await client.query("COMMIT");
      return {
        ok: true,
        id,
        trashed: true,
        deletedAt: trashed.rows[0]!.deleted_at,
        purgeAfter: trashed.rows[0]!.purge_after,
        revokedSessions: sessions.rowCount ?? 0,
      };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  });

  app.get("/api/admin/reservations", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const query = req.query as { status?: unknown; limit?: string; offset?: string };
    if (query.status !== undefined && typeof query.status !== "string") {
      return deny(reply, 400, "invalid_filter", fieldDetail("status", "invalid_type"));
    }
    const { limit, offset } = queuePagination(query);
    // Deterministic order (check_in, then created_at, then id) so offset
    // pages cannot repeat or skip rows that share a check-in date.
    const where = query.status ? "WHERE status = $1" : "";
    const filterParams = query.status ? [query.status] : [];
    const [rows, counted] = await Promise.all([
      ctx.pool.query(
        `SELECT r.*, link.url AS tab_payment_link_url,
                link.attached_at AS tab_payment_link_attached_at,
                link.last_sent_at AS tab_payment_link_sent_at,
                link.send_count AS tab_payment_link_send_count,
                link.email_delivered_at AS tab_payment_link_email_delivered_at,
                link.email_delivery_failed_at AS tab_payment_link_email_delivery_failed_at,
                link.account_seen_at AS tab_payment_link_account_seen_at
           FROM reservations r
           LEFT JOIN reservation_payment_links link ON link.reservation_id = r.id
          ${where.replace("status", "r.status")}
          ORDER BY r.check_in DESC, r.created_at DESC, r.id DESC
          LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}`,
        [...filterParams, limit, offset],
      ),
      ctx.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM reservations ${where}`,
        filterParams,
      ),
    ]);
    const total = counted.rows[0]?.total ?? 0;
    // #59: a viewer-only account must not receive the guest contact
    // details or the Tab payment link. Reference + guest email is the
    // public cancellation proof, so handing both to a read-only role
    // would let it cancel other guests' bookings outside the dashboard.
    const viewerOnly =
      identity.roles.includes("viewer") &&
      !identity.roles.includes("staff") &&
      !identity.roles.includes("admin");
    return {
      reservations: viewerOnly
        ? rows.rows.map((row) => ({
            ...row,
            guest_email: "",
            guest_phone: "",
            tab_payment_link_url: null,
          }))
        : rows.rows,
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
    const body = req.body as { status?: unknown; paymentDueHours?: unknown } | null;
    const next = typeof body?.status === "string" ? body.status : "";
    const paymentDueHours = body?.paymentDueHours === undefined ? 24 : Number(body.paymentDueHours);
    if (
      next === "awaiting_payment" &&
      (!Number.isInteger(paymentDueHours) || paymentDueHours < 1 || paymentDueHours > 168)
    ) {
      return deny(reply, 400, "invalid_payment_due_hours");
    }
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
        guest_email: string | null;
        price: { totalMinor?: unknown; depositMinor?: unknown; currency?: string };
        rate_plan_snapshot: unknown;
        guest_language: string;
        payment_due_at: Date | null;
        source: string;
      }>(
        `SELECT status, reference, category_id, check_in::text AS check_in,
                check_out::text AS check_out, nights, rooms, adults, children,
                guest_name, guest_email, guest_language, price,
                rate_plan_snapshot, payment_due_at, source
           FROM reservations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      const from = row.status;
      if (from !== next && !(RESERVATION_TRANSITIONS[from] ?? []).includes(next)) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "invalid_status_transition");
      }
      // Confirmation gate: settled net must cover the frozen policy
      // target. Deposit bookings confirm once the deposit is settled and
      // keep the remainder due at the property; full prepay needs the
      // total; offline pay-at-property needs nothing up front. This also
      // refuses re-setting confirmed on a legacy confirmed row that has
      // not met its policy target, without altering that existing row.
      const paymentPolicy =
        row.rate_plan_snapshot && typeof row.rate_plan_snapshot === "object"
          ? (row.rate_plan_snapshot as { payment?: unknown }).payment
          : undefined;
      let confirmedWithOutstandingBalance = false;
      let outstandingMinor = 0;
      if (next === "confirmed") {
        const dueMinor = confirmationDueMinor(
          row.price,
          typeof paymentPolicy === "string" ? paymentPolicy : null,
          row.source,
        );
        if (dueMinor === null) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "reservation_price_invalid");
        }
        const totals = await ledgerTotals(client, id);
        const totalMinor = Number(row.price?.totalMinor ?? 0);
        outstandingMinor = Math.max(0, totalMinor - totals.netBase);
        confirmedWithOutstandingBalance = outstandingMinor > 0;
        if (totals.netBase < dueMinor) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "payment_required_before_confirmation");
        }
      }
      // Same-status is an idempotent no-op, as in the old transition guard.
      if (from === next) {
        let paymentDueAt = row.payment_due_at;
        if (next === "awaiting_payment" && body?.paymentDueHours !== undefined) {
          const refreshed = await client.query<{ payment_due_at: Date }>(
            `UPDATE reservations
                SET payment_due_at = now() + ($2 || ' hours')::interval,
                    updated_at = now()
              WHERE id = $1 RETURNING payment_due_at`,
            [id, String(paymentDueHours)],
          );
          paymentDueAt = refreshed.rows[0]?.payment_due_at ?? paymentDueAt;
          await audit(client, identity.userId, "reservation.payment_deadline_set", id, {
            paymentDueHours,
          });
        }
        await client.query("COMMIT");
        return { ok: true, status: next, replay: true, paymentDueAt };
      }
      // Refund ledger gates: refund_pending requires collected money;
      // refunded requires a completed refund and none still pending (a
      // partial refund may close the stay, e.g. a retained fee).
      if (next === "refund_pending" || next === "refunded") {
        const totals = await ledgerTotals(client, id);
        if (next === "refund_pending") {
          if (totals.collectedBase <= 0) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "refund_ledger_required");
          }
        } else if (totals.refundCompletedBase <= 0 || totals.refundPendingBase > 0) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "refund_not_completed");
        }
      }
      const updated = await client.query<{ payment_due_at: Date | null }>(
        `UPDATE reservations
            SET status = $2,
                payment_due_at = CASE
                  WHEN $2 = 'awaiting_payment'
                    THEN now() + ($3 || ' hours')::interval
                  WHEN $2 IN ('confirmed','cancelled','expired') THEN NULL
                  ELSE payment_due_at END,
                updated_at = now()
          WHERE id = $1 RETURNING payment_due_at`,
        [id, next, String(paymentDueHours)],
      );
      await audit(client, identity.userId, "reservation.status_changed", id, {
        from,
        to: next,
        ...(next === "confirmed"
          ? {
              paymentPolicy: typeof paymentPolicy === "string" ? paymentPolicy : null,
              confirmedWithOutstandingBalance,
              outstandingMinor,
            }
          : {}),
      });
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
          guestEmail: row.guest_email ?? "",
          roomName: category.rows[0]?.name ?? {},
          checkIn: row.check_in,
          checkOut: row.check_out,
          nights: row.nights,
          adults: row.adults,
          children: row.children,
          rooms: row.rooms,
          status: next,
          totalMinor: row.price?.totalMinor ?? null,
          currency: "USD",
          source: row.source,
        });
      }
      await client.query("COMMIT");
      return { ok: true, status: next, paymentDueAt: updated.rows[0]?.payment_due_at ?? null };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/reservations/:id/tab-payment-link/send", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = tabPaymentLinkSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_tab_payment_link");
    const url = validTabPaymentUrl(parsed.data.url);
    if (!url) return deny(reply, 400, "tab_payment_link_domain_not_allowed");
    const idempotencyKey = String(req.headers["idempotency-key"] ?? "").trim();
    if (!idempotencyKey || idempotencyKey.length > 128) {
      return deny(reply, 400, "idempotency_key_required");
    }
    const allowed = await consumeRateLimit(ctx.pool, `tab-link-send:${identity.userId}`, 60, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tab-link:${id}`]);
      const current = await client.query<{
        id: string;
        reference: string;
        category_id: string;
        check_in: string;
        check_out: string;
        nights: number;
        rooms: number;
        adults: number;
        children: number;
        guest_name: string;
        guest_email: string | null;
        guest_language: string;
        guest_user_id: string | null;
        account_email: string | null;
        account_verified: boolean | null;
        category_name: unknown;
        price: { totalMinor?: unknown; depositMinor?: unknown; currency?: string };
        rate_plan_snapshot: unknown;
        status: string;
        payment_due_at: Date | null;
        deadline_passed: boolean;
      }>(
        `SELECT r.id, r.reference, r.category_id, r.check_in::text AS check_in,
                r.check_out::text AS check_out, r.nights, r.rooms, r.adults,
                r.children, r.guest_name, r.guest_email, r.guest_language,
                r.guest_user_id, u.email AS account_email,
                u.email_verified AS account_verified, c.name AS category_name,
                r.price, r.rate_plan_snapshot, r.status, r.payment_due_at,
                (r.payment_due_at IS NOT NULL AND r.payment_due_at < now()) AS deadline_passed
           FROM reservations r
           LEFT JOIN room_categories c ON c.id = r.category_id
           LEFT JOIN "user" u ON u.id = r.guest_user_id
          WHERE r.id = $1 FOR UPDATE OF r`,
        [id],
      );
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      if (!row.guest_user_id || !row.account_email || !row.account_verified) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "registered_customer_required");
      }
      if (
        !["pending", "awaiting_payment", "payment_failed"].includes(row.status) ||
        row.deadline_passed
      ) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "reservation_not_payable");
      }
      const existing = await client.query<{
        id: string;
        url: string;
        last_email_outbox_id: string | null;
        last_idempotency_key: string | null;
        last_sent_at: Date | null;
        send_count: number;
      }>(`SELECT * FROM reservation_payment_links WHERE reservation_id = $1 FOR UPDATE`, [id]);
      const prior = existing.rows[0];
      if (prior?.last_idempotency_key === idempotencyKey) {
        if (prior.url !== url) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "idempotency_conflict");
        }
        await client.query("COMMIT");
        return {
          ok: true,
          replay: true,
          paymentLink: prior,
          emailOutboxId: prior.last_email_outbox_id,
          accountNotification: "already_sent",
        };
      }
      if (prior && prior.url === url && !parsed.data.resend) {
        await client.query("COMMIT");
        return {
          ok: true,
          replay: true,
          paymentLink: prior,
          emailOutboxId: prior.last_email_outbox_id,
          accountNotification: "already_sent",
        };
      }
      const dueAt = row.payment_due_at ?? new Date(Date.now() + 24 * 3600 * 1000);
      await client.query(
        `UPDATE reservations
            SET status = 'awaiting_payment',
                payment_due_at = COALESCE(payment_due_at, $2),
                updated_at = now()
          WHERE id = $1`,
        [id, dueAt],
      );
      const payload = {
        reference: row.reference,
        guest_name: row.guest_name,
        guest_email: row.account_email,
        room_name: row.category_name ?? {},
        check_in: row.check_in,
        check_out: row.check_out,
        nights: row.nights,
        adults: row.adults,
        children: row.children,
        rooms: row.rooms,
        status: "awaiting_payment",
        locale: row.guest_language ?? "en",
        total_minor: row.price?.totalMinor ?? null,
        deposit_minor: row.price?.depositMinor ?? null,
        currency: "USD",
        price: row.price,
        rate_plan_snapshot: row.rate_plan_snapshot,
        payment_link_url: url,
        payment_due_at: new Date(dueAt).toISOString(),
      };
      const dedupeKey = `${id}:tab_payment_link:${idempotencyKey}`;
      const email = await client.query<{ id: string }>(
        `INSERT INTO email_outbox (reservation_id, kind, dedupe_key, to_email, payload)
         VALUES ($1, 'tab_payment_link', $2, $3, $4)
         ON CONFLICT (dedupe_key) DO UPDATE SET dedupe_key = EXCLUDED.dedupe_key
         RETURNING id`,
        [id, dedupeKey, row.account_email, JSON.stringify(payload)],
      );
      const emailId = email.rows[0]?.id;
      const saved = await client.query(
        `INSERT INTO reservation_payment_links
           (reservation_id, url, attached_by, attached_at, last_sent_by,
            last_sent_at, send_count, last_email_outbox_id, last_idempotency_key)
         VALUES ($1, $2, $3, now(), $3, now(), 1, $4, $5)
         ON CONFLICT (reservation_id) DO UPDATE SET
           url = EXCLUDED.url,
           attached_by = EXCLUDED.attached_by,
           attached_at = now(),
           last_sent_by = EXCLUDED.last_sent_by,
           last_sent_at = now(),
           send_count = reservation_payment_links.send_count + 1,
           last_email_outbox_id = EXCLUDED.last_email_outbox_id,
           last_idempotency_key = EXCLUDED.last_idempotency_key,
           email_delivered_at = NULL,
           email_delivery_failed_at = NULL,
           account_seen_at = NULL,
           updated_at = now()
         RETURNING *`,
        [id, url, identity.userId, emailId, idempotencyKey],
      );
      // Same transaction as the email outbox row and account-visible link:
      // commit publishes all three together, rollback publishes none.
      await client.query(
        `INSERT INTO domain_events
           (audience, resource, action, subject_id, recipient_user_id)
         VALUES ('customer', 'tab_payment_link', 'sent', $1, $2)`,
        [id, row.guest_user_id],
      );
      await client.query(`SELECT pg_notify('siwa_domain_events', $1)`, [id]);
      await audit(
        client,
        identity.userId,
        parsed.data.resend ? "payment.tab_link_resent" : "payment.tab_link_sent",
        id,
        { reference: row.reference, emailOutboxId: emailId, recipient: row.account_email },
      );
      await client.query("COMMIT");
      return reply.code(201).send({
        ok: true,
        replay: false,
        paymentLink: saved.rows[0],
        emailOutboxId: emailId,
        emailStatus: "queued",
        accountNotification: "sent",
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/reservations/:id/tab-payment-verified", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = tabPaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_tab_payment");
    const data = parsed.data;
    if (data.baseAmountMinor !== data.amountMinor || data.exchangeRate !== 1) {
      return deny(reply, 400, "invalid_payment_conversion");
    }
    const externalReference = `TAB:${data.tabReference}`;
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `tab-payment:${externalReference}`,
      ]);
      const existing = await client.query<{
        id: string;
        reservation_id: string;
        amount_minor: string;
        currency: string;
        base_amount_minor: string;
        status: string;
      }>(
        `SELECT id, reservation_id, amount_minor::text, currency,
                base_amount_minor::text, status
           FROM payments WHERE external_reference = $1 FOR UPDATE`,
        [externalReference],
      );
      const prior = existing.rows[0];
      if (prior) {
        const same =
          prior.reservation_id === id &&
          Number(prior.amount_minor) === data.amountMinor &&
          prior.currency === data.currency &&
          Number(prior.base_amount_minor) === data.baseAmountMinor &&
          prior.status === "succeeded";
        if (!same) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "tab_reference_conflict");
        }
        const current = await client.query<{ status: string }>(
          `SELECT status FROM reservations WHERE id = $1`,
          [id],
        );
        await client.query("COMMIT");
        return {
          ok: true,
          replay: true,
          paymentId: prior.id,
          status: current.rows[0]?.status ?? "confirmed",
          confirmed: (current.rows[0]?.status ?? "confirmed") === "confirmed",
          externalReference,
        };
      }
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
        guest_email: string | null;
        guest_language: string;
        price: { totalMinor?: unknown; depositMinor?: unknown; currency?: string };
        rate_plan_snapshot: unknown;
        payment_due_at: Date | null;
        payment_deadline_passed: boolean;
        source: string;
      }>(
        `SELECT status, reference, category_id, check_in::text AS check_in,
                check_out::text AS check_out, nights, rooms, adults, children,
                guest_name, guest_email, guest_language, price,
                rate_plan_snapshot, payment_due_at,
                (payment_due_at IS NOT NULL AND payment_due_at < now())
                  AS payment_deadline_passed,
                source
           FROM reservations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      if (!["pending", "awaiting_payment", "payment_failed"].includes(row.status)) {
        await audit(client, identity.userId, "payment.tab_manual_review", id, {
          reason: "reservation_not_payable",
          status: row.status,
          externalReference,
        });
        await client.query("COMMIT");
        return deny(reply, 409, "reservation_not_payable");
      }
      if (row.payment_deadline_passed) {
        await audit(client, identity.userId, "payment.tab_manual_review", id, {
          reason: "payment_deadline_passed",
          externalReference,
        });
        await client.query("COMMIT");
        return deny(reply, 409, "payment_deadline_passed");
      }
      const totalMinor = Number(row.price?.totalMinor ?? 0);
      // A verified Tab payment confirms once the frozen policy target is
      // settled: the deposit for deposit bookings (remainder due at the
      // property), or the full total for full prepay.
      const tabPaymentPolicy =
        row.rate_plan_snapshot && typeof row.rate_plan_snapshot === "object"
          ? (row.rate_plan_snapshot as { payment?: unknown }).payment
          : undefined;
      const dueMinor = confirmationDueMinor(
        row.price,
        typeof tabPaymentPolicy === "string" ? tabPaymentPolicy : null,
        row.source,
      );
      if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0 || dueMinor === null) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "reservation_price_invalid");
      }
      const settled = await client.query<{ net: string }>(
        `SELECT COALESCE(sum(CASE
                  WHEN kind = 'payment' AND status = 'succeeded' THEN base_amount_minor
                  WHEN kind = 'refund' AND status IN ('refund_pending','refund_completed')
                    THEN -base_amount_minor ELSE 0 END), 0)::text AS net
           FROM payments WHERE reservation_id = $1`,
        [id],
      );
      const settledBefore = Number(settled.rows[0]?.net ?? 0);
      if (settledBefore + data.baseAmountMinor > totalMinor) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "payment_amount_exceeds_total");
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO payments
           (reservation_id, kind, amount_minor, currency, status, method,
            base_amount_minor, exchange_rate, note, external_reference, recorded_by)
         VALUES ($1,'payment',$2,$3,'succeeded','other',$4,$5,$6,$7,$8)
         RETURNING id`,
        [
          id,
          data.amountMinor,
          data.currency,
          data.baseAmountMinor,
          data.exchangeRate,
          data.note || `Tab Advance Booking verified for ${row.reference}`,
          externalReference,
          identity.userId,
        ],
      );
      const paymentId = inserted.rows[0]?.id;
      if (!paymentId) throw new Error("tab_payment_insert_failed");
      const settledAfter = settledBefore + data.baseAmountMinor;
      const confirmed = settledAfter >= dueMinor;
      const nextStatus = confirmed ? "confirmed" : "awaiting_payment";
      await client.query(
        `UPDATE reservations
            SET status = $2,
                payment_due_at = CASE WHEN $2 = 'confirmed' THEN NULL
                  ELSE COALESCE(payment_due_at, now() + interval '24 hours') END,
                updated_at = now()
          WHERE id = $1`,
        [id, nextStatus],
      );
      await audit(client, identity.userId, "payment.tab_verified", id, {
        paymentId,
        externalReference,
        amountMinor: data.amountMinor,
        currency: data.currency,
        baseAmountMinor: data.baseAmountMinor,
        dueMinor,
        settledBaseMinor: settledAfter,
        confirmed,
      });
      if (row.status !== nextStatus) {
        await audit(client, identity.userId, "reservation.status_changed", id, {
          from: row.status,
          to: nextStatus,
          reason: "tab_payment_verified",
        });
      }
      const category = await client.query<{ name: unknown }>(
        `SELECT name FROM room_categories WHERE id = $1`,
        [row.category_id],
      );
      const facts = {
        id,
        reference: row.reference,
        guestName: row.guest_name,
        guestEmail: row.guest_email ?? "",
        roomName: category.rows[0]?.name ?? {},
        checkIn: row.check_in,
        checkOut: row.check_out,
        nights: row.nights,
        adults: row.adults,
        children: row.children,
        rooms: row.rooms,
        status: nextStatus,
        totalMinor: row.price?.totalMinor ?? null,
        currency: "USD",
        source: row.source,
        language: row.guest_language,
        price: row.price,
        ratePlanSnapshot: row.rate_plan_snapshot,
        paymentId,
        paidMinor: data.amountMinor,
        paidCurrency: data.currency,
      };
      await enqueueReservationEmails(client, "payment_received", facts);
      if (confirmed) await enqueueReservationEmails(client, "confirmed", facts);
      await client.query("COMMIT");
      return reply.code(201).send({
        ok: true,
        replay: false,
        paymentId,
        status: nextStatus,
        confirmed,
        externalReference,
        dueMinor,
        settledBaseMinor: settledAfter,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const code = (error as { code?: unknown })?.code;
      if (code === "23505") return deny(reply, 409, "tab_reference_conflict");
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/admin/tab-receipts", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { limit, offset } = queuePagination(req.query as { limit?: string; offset?: string });
    const [receipts, allocations, eligible, summary, counted] = await Promise.all([
      ctx.pool.query(
        `SELECT id, received_on::text AS received_on,
                gross_amount_minor::text AS gross_amount_minor,
                fee_amount_minor::text AS fee_amount_minor,
                (gross_amount_minor - fee_amount_minor)::text AS net_amount_minor,
                currency, external_reference, note, recorded_by,
                voided_at, voided_by, void_reason, created_at
           FROM tab_receipts
          ORDER BY received_on DESC, created_at DESC, id DESC
          LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      ctx.pool.query(
        `SELECT a.receipt_id, a.payment_id, a.amount_minor::text AS amount_minor,
                p.external_reference AS payment_reference,
                r.reference AS reservation_reference, r.guest_name
           FROM tab_receipt_allocations a
           JOIN payments p ON p.id = a.payment_id
           JOIN reservations r ON r.id = p.reservation_id
          ORDER BY a.created_at DESC
          LIMIT 500`,
      ),
      ctx.pool.query(
        `SELECT p.id AS payment_id, p.reservation_id,
                r.reference AS reservation_reference, r.guest_name,
                p.external_reference AS payment_reference,
                p.amount_minor::text AS amount_minor,
                COALESCE(sum(a.amount_minor) FILTER (WHERE tr.voided_at IS NULL), 0)::text
                  AS allocated_minor,
                (p.amount_minor - COALESCE(sum(a.amount_minor)
                  FILTER (WHERE tr.voided_at IS NULL), 0))::text AS remaining_minor,
                p.created_at
           FROM payments p
           JOIN reservations r ON r.id = p.reservation_id
           LEFT JOIN tab_receipt_allocations a ON a.payment_id = p.id
           LEFT JOIN tab_receipts tr ON tr.id = a.receipt_id
          WHERE p.kind = 'payment' AND p.status = 'succeeded'
            AND p.currency = 'USD'
            AND p.external_reference LIKE 'TAB:%'
          GROUP BY p.id, r.reference, r.guest_name
          ORDER BY p.created_at DESC
          LIMIT 500`,
      ),
      ctx.pool.query<{
        verified_minor: string;
        allocated_minor: string;
        gross_received_minor: string;
        fee_minor: string;
        net_received_minor: string;
        unallocated_receipt_minor: string;
      }>(
        `WITH verified AS (
           SELECT COALESCE(sum(amount_minor), 0) AS amount
             FROM payments
            WHERE kind = 'payment' AND status = 'succeeded' AND currency = 'USD'
              AND external_reference LIKE 'TAB:%'
         ), allocated AS (
           SELECT COALESCE(sum(a.amount_minor), 0) AS amount
             FROM tab_receipt_allocations a
             JOIN tab_receipts tr ON tr.id = a.receipt_id
            WHERE tr.voided_at IS NULL
         ), receipts AS (
           SELECT COALESCE(sum(gross_amount_minor), 0) AS gross,
                  COALESCE(sum(fee_amount_minor), 0) AS fees,
                  COALESCE(sum(gross_amount_minor - fee_amount_minor), 0) AS net
             FROM tab_receipts WHERE voided_at IS NULL
         )
         SELECT verified.amount::text AS verified_minor,
                allocated.amount::text AS allocated_minor,
                receipts.gross::text AS gross_received_minor,
                receipts.fees::text AS fee_minor,
                receipts.net::text AS net_received_minor,
                GREATEST(receipts.gross - allocated.amount, 0)::text
                  AS unallocated_receipt_minor
           FROM verified, allocated, receipts`,
      ),
      ctx.pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM tab_receipts`),
    ]);
    const row = summary.rows[0];
    const verifiedMinor = Number(row?.verified_minor ?? 0);
    const allocatedMinor = Number(row?.allocated_minor ?? 0);
    return {
      items: receipts.rows,
      allocations: allocations.rows,
      eligiblePayments: eligible.rows,
      summary: {
        currency: "USD",
        verifiedMinor,
        allocatedMinor,
        outstandingMinor: Math.max(verifiedMinor - allocatedMinor, 0),
        grossReceivedMinor: Number(row?.gross_received_minor ?? 0),
        feeMinor: Number(row?.fee_minor ?? 0),
        netReceivedMinor: Number(row?.net_received_minor ?? 0),
        unallocatedReceiptMinor: Number(row?.unallocated_receipt_minor ?? 0),
      },
      limit,
      offset,
      total: counted.rows[0]?.total ?? receipts.rows.length,
      hasMore: offset + receipts.rows.length < (counted.rows[0]?.total ?? 0),
    };
  });

  app.post("/api/admin/tab-receipts", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = tabReceiptSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_tab_receipt");
    const data = parsed.data;
    const allocationError = validateTabReceiptAllocations(data.grossAmountMinor, data.allocations);
    if (allocationError) return deny(reply, 400, allocationError);
    const received = new Date(`${data.receivedOn}T00:00:00Z`);
    if (
      Number.isNaN(received.getTime()) ||
      received.toISOString().slice(0, 10) !== data.receivedOn
    ) {
      return deny(reply, 400, "invalid_received_date");
    }
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `tab-receipt:${data.externalReference}`,
      ]);
      const existing = await client.query<{
        id: string;
        received_on: string;
        gross_amount_minor: string;
        fee_amount_minor: string;
        note: string;
        voided_at: Date | null;
      }>(
        `SELECT id, received_on::text AS received_on,
                gross_amount_minor::text, fee_amount_minor::text, note, voided_at
           FROM tab_receipts WHERE external_reference = $1 FOR UPDATE`,
        [data.externalReference],
      );
      const prior = existing.rows[0];
      if (prior) {
        const priorAllocations = await client.query<{
          payment_id: string;
          amount_minor: string;
        }>(
          `SELECT payment_id, amount_minor::text FROM tab_receipt_allocations
            WHERE receipt_id = $1 ORDER BY payment_id`,
          [prior.id],
        );
        const requested = [...data.allocations].sort((a, b) =>
          a.paymentId.localeCompare(b.paymentId),
        );
        const sameAllocations =
          priorAllocations.rows.length === requested.length &&
          priorAllocations.rows.every(
            (row, index) =>
              row.payment_id === requested[index]?.paymentId &&
              Number(row.amount_minor) === requested[index]?.amountMinor,
          );
        await client.query("ROLLBACK");
        if (!sameTabReceipt(prior, data) || !sameAllocations) {
          return deny(reply, 409, "tab_receipt_reference_conflict");
        }
        return {
          ok: true,
          replay: true,
          id: prior.id,
          netAmountMinor: tabReceiptNetMinor(data.grossAmountMinor, data.feeAmountMinor),
        };
      }

      for (const allocation of data.allocations) {
        const payment = await client.query<{
          amount_minor: string;
          allocated_minor: string;
        }>(
          `SELECT p.amount_minor::text,
                  COALESCE(sum(a.amount_minor) FILTER (WHERE tr.voided_at IS NULL), 0)::text
                    AS allocated_minor
             FROM payments p
             LEFT JOIN tab_receipt_allocations a ON a.payment_id = p.id
             LEFT JOIN tab_receipts tr ON tr.id = a.receipt_id
            WHERE p.id = $1 AND p.kind = 'payment' AND p.status = 'succeeded'
              AND p.currency = 'USD' AND p.external_reference LIKE 'TAB:%'
            GROUP BY p.id
            FOR UPDATE OF p`,
          [allocation.paymentId],
        );
        const row = payment.rows[0];
        if (!row) {
          await client.query("ROLLBACK");
          return deny(reply, 400, "tab_payment_not_eligible");
        }
        if (Number(row.allocated_minor) + allocation.amountMinor > Number(row.amount_minor)) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "tab_allocation_exceeds_payment");
        }
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO tab_receipts
           (received_on, gross_amount_minor, fee_amount_minor, currency,
            external_reference, note, recorded_by)
         VALUES ($1, $2, $3, 'USD', $4, $5, $6)
         RETURNING id`,
        [
          data.receivedOn,
          data.grossAmountMinor,
          data.feeAmountMinor,
          data.externalReference,
          data.note,
          identity.userId,
        ],
      );
      const receiptId = inserted.rows[0]?.id;
      if (!receiptId) throw new Error("tab_receipt_insert_failed");
      for (const allocation of data.allocations) {
        await client.query(
          `INSERT INTO tab_receipt_allocations (receipt_id, payment_id, amount_minor)
           VALUES ($1, $2, $3)`,
          [receiptId, allocation.paymentId, allocation.amountMinor],
        );
      }
      await audit(client, identity.userId, "tab_receipt.recorded", receiptId, {
        externalReference: data.externalReference,
        receivedOn: data.receivedOn,
        grossAmountMinor: data.grossAmountMinor,
        feeAmountMinor: data.feeAmountMinor,
        netAmountMinor: tabReceiptNetMinor(data.grossAmountMinor, data.feeAmountMinor),
        currency: "USD",
        allocations: data.allocations,
      });
      await client.query("COMMIT");
      return reply.code(201).send({
        ok: true,
        replay: false,
        id: receiptId,
        netAmountMinor: tabReceiptNetMinor(data.grossAmountMinor, data.feeAmountMinor),
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const code = (error as { code?: unknown })?.code;
      if (code === "23505") return deny(reply, 409, "tab_receipt_reference_conflict");
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/tab-receipts/:id/void", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 400, "invalid_tab_receipt");
    const parsed = tabReceiptVoidSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_tab_receipt_void");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{
        external_reference: string;
        gross_amount_minor: string;
        fee_amount_minor: string;
        voided_at: Date | null;
        void_reason: string;
      }>(
        `SELECT external_reference, gross_amount_minor::text,
                fee_amount_minor::text, voided_at, void_reason
           FROM tab_receipts WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = existing.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "tab_receipt_not_found");
      }
      if (row.voided_at) {
        await client.query("ROLLBACK");
        if (row.void_reason === parsed.data.reason) return { ok: true, replay: true, id };
        return deny(reply, 409, "tab_receipt_already_voided");
      }
      await client.query(
        `UPDATE tab_receipts
            SET voided_at = now(), voided_by = $2, void_reason = $3
          WHERE id = $1`,
        [id, identity.userId, parsed.data.reason],
      );
      await audit(client, identity.userId, "tab_receipt.voided", id, {
        externalReference: row.external_reference,
        grossAmountMinor: Number(row.gross_amount_minor),
        feeAmountMinor: Number(row.fee_amount_minor),
        reason: parsed.data.reason,
      });
      await client.query("COMMIT");
      return { ok: true, replay: false, id };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/admin/contact-messages", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const query = req.query as { status?: unknown; limit?: string; offset?: string };
    if (query.status !== undefined && typeof query.status !== "string") {
      return deny(reply, 400, "invalid_filter", fieldDetail("status", "invalid_type"));
    }
    const { limit, offset } = queuePagination(query);
    const where = query.status ? "WHERE cm.status = $1" : "";
    const filterParams = query.status ? [query.status] : [];
    const [rows, counted] = await Promise.all([
      ctx.pool.query(
        `SELECT cm.id, cm.name, cm.email, cm.phone, cm.subject, cm.message, cm.status, cm.created_at,
                EXISTS (SELECT 1 FROM "user" u
                         WHERE lower(u.email) = lower(cm.email) AND u.email_verified = true)
                  AS account_linked,
                (SELECT r.reference FROM reservations r
                  WHERE r.reference = ANY(
                          COALESCE((SELECT array_agg(DISTINCT m[1])
                                      FROM regexp_matches(upper(cm.subject || ' ' || cm.message), 'SP-[A-Z0-9]{6,}', 'g') AS m),
                                   ARRAY[]::text[]))
                    AND lower(r.guest_email) = lower(cm.email)
                  LIMIT 1) AS booking_reference,
                (SELECT count(*)::int FROM contact_message_replies r
                  WHERE r.contact_message_id = cm.id) AS reply_count,
                (SELECT max(r.created_at) FROM contact_message_replies r
                  WHERE r.contact_message_id = cm.id) AS last_reply_at,
                COALESCE((SELECT json_agg(
                            json_build_object(
                              'id', r.id,
                              'body', r.body,
                              'sender_name', r.sender_name,
                              'account_linked', r.account_linked,
                              'email_status', e.status,
                              'email_sent_at', e.sent_at,
                              'created_at', r.created_at
                            ) ORDER BY r.created_at ASC, r.id ASC)
                          FROM contact_message_replies r
                          LEFT JOIN email_outbox e ON e.id = r.email_outbox_id
                          WHERE r.contact_message_id = cm.id),
                         '[]'::json) AS replies
           FROM contact_messages cm ${where}
          ORDER BY cm.created_at DESC, cm.id DESC
          LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}`,
        [...filterParams, limit, offset],
      ),
      ctx.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM contact_messages cm ${where}`,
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
    if (!isUuid(id)) return deny(reply, 400, "invalid_id", fieldDetail("id", "invalid_uuid"));
    const body = req.body as { status?: unknown } | null;
    if (body?.status !== "read" && body?.status !== "archived" && body?.status !== "new") {
      return deny(reply, 400, "invalid_status");
    }
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query(
        `UPDATE contact_messages SET status = $2, updated_at = now() WHERE id = $1 RETURNING id`,
        [id, body.status],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "message_not_found");
      }
      await audit(client, identity.userId, "contact_message.status_changed", id, {
        status: body.status,
      });
      await client.query("COMMIT");
      return { ok: true, status: body.status };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/admin/contact-messages/:id", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 400, "invalid_id", fieldDetail("id", "invalid_uuid"));
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const deleted = await client.query(`DELETE FROM contact_messages WHERE id = $1`, [id]);
      if (!deleted.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "message_not_found");
      }
      await audit(client, identity.userId, "contact_message.deleted", id, {});
      await client.query("COMMIT");
      return { ok: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

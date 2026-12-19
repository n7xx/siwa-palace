import type { FastifyInstance } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { z } from "zod";
import { PRIVILEGED_REAUTH_TTL_SECONDS, REAUTH_TTL_SECONDS, SOCIAL_PROVIDER_IDS } from "../auth.js";
import {
  audit,
  consumeRateLimit,
  currentIdentity,
  consumeReauthGrant,
  deny,
  hashToken,
  newToken,
  requireAuth,
  requireVerified,
  safeHashEqual,
} from "../identity.js";
import type { RouteContext } from "./context.js";
import { parsePagination } from "../pagination.js";

const profileSchema = z
  .object({
    fullName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(30).optional(),
    country: z.string().trim().max(80).optional(),
    avatarUrl: z.string().trim().max(2048).optional(),
  })
  .strict();

const reauthSchema = z.object({
  password: z.string().min(1).max(128),
  purpose: z.enum(["sensitive", "admin", "link"]),
  providerId: z.enum(SOCIAL_PROVIDER_IDS).optional(),
});

export function registerAccountRoutes(app: FastifyInstance, ctx: RouteContext): void {
  // Session probe: anonymous visitors get 200 with a null user instead
  // of 401. The root provider calls this on every public page, and a 401
  // there logs a console error for every signed-out visitor (the sole
  // Lighthouse best-practices deduction). No identity data is exposed:
  // roles, providers and profile stay empty until a session resolves.
  app.get("/api/me", async (req) => {
    const identity = await currentIdentity(ctx.auth, ctx.pool, req);
    if (!identity) return { user: null, roles: [], providers: [], profile: null };
    const profile = await ctx.pool.query(
      `SELECT full_name, phone, country, avatar_url FROM profiles WHERE id = $1`,
      [identity.userId],
    );
    const accounts = await ctx.pool.query<{ provider_id: string }>(
      `SELECT provider_id FROM account WHERE user_id = $1 ORDER BY provider_id`,
      [identity.userId],
    );
    return {
      user: {
        id: identity.userId,
        email: identity.email,
        emailVerified: identity.emailVerified,
      },
      roles: identity.roles,
      providers: accounts.rows.map((r) => r.provider_id),
      profile: profile.rows[0] ?? null,
    };
  });

  app.patch("/api/me/profile", async (req, reply) => {
    const identity = await requireAuth(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_profile");
    const current = await ctx.pool.query(
      `SELECT full_name, phone, country, avatar_url FROM profiles WHERE id = $1`,
      [identity.userId],
    );
    const next = {
      full_name: parsed.data.fullName ?? current.rows[0]?.full_name ?? "",
      phone: parsed.data.phone ?? current.rows[0]?.phone ?? "",
      country: parsed.data.country ?? current.rows[0]?.country ?? "",
      avatar_url: parsed.data.avatarUrl ?? current.rows[0]?.avatar_url ?? "",
    };
    await ctx.pool.query(
      `INSERT INTO profiles (id, email, full_name, phone, country, avatar_url)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
         country = EXCLUDED.country, avatar_url = EXCLUDED.avatar_url,
         updated_at = now()`,
      [identity.userId, identity.email, next.full_name, next.phone, next.country, next.avatar_url],
    );
    return { ok: true, profile: next };
  });

  app.get("/api/me/reservations", async (req, reply) => {
    const identity = await requireAuth(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    // Ownership by guest_user_id only; email matching never grants access.
    // Bounded pagination: default keeps the historical first page of 50;
    // limit caps at 100 and total/hasMore let clients page beyond it.
    const { limit, offset } = parsePagination(req.query as { limit?: string; offset?: string });
    const total = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM reservations WHERE guest_user_id = $1`,
      [identity.userId],
    );
    // Payment summary mirrors src/lib/booking/finance.ts: only settled
    // movements count (succeeded payments minus completed refunds, in
    // base currency), and outstanding applies to active bookings only.
    // Aggregated in one lateral join so the list stays a single query.
    const rows = await ctx.pool.query(
      `SELECT r.id, r.reference, r.category_id, r.check_in, r.check_out,
              r.nights, r.rooms, r.adults, r.children, r.status, r.price,
              r.rate_plan_snapshot, r.created_at, r.payment_due_at,
              CASE WHEN r.status IN ('pending', 'awaiting_payment', 'payment_failed')
                        AND (r.payment_due_at IS NULL OR r.payment_due_at >= now())
                   THEN link.url ELSE NULL END AS payment_link_url,
              link.attached_at AS payment_link_issued_at,
              link.last_sent_at AS payment_link_sent_at,
              jsonb_build_object(
                'collectedMinor', pay.collected,
                'refundedMinor', pay.refunded,
                'netMinor', pay.collected - pay.refunded,
                'outstandingMinor',
                  CASE WHEN r.status IN ('pending', 'awaiting_payment', 'confirmed')
                       THEN GREATEST(0, COALESCE((r.price->>'totalMinor')::bigint, 0)
                                         - (pay.collected - pay.refunded))
                       ELSE 0 END
              ) AS payment
         FROM reservations r
         LEFT JOIN reservation_payment_links link ON link.reservation_id = r.id
         LEFT JOIN LATERAL (
           SELECT COALESCE(sum(base_amount_minor) FILTER
                    (WHERE kind = 'payment' AND status = 'succeeded'), 0)::bigint AS collected,
                  COALESCE(sum(base_amount_minor) FILTER
                    (WHERE kind = 'refund' AND status = 'refund_completed'), 0)::bigint AS refunded
             FROM payments WHERE reservation_id = r.id
         ) pay ON true
        WHERE r.guest_user_id = $1
        ORDER BY r.check_in DESC, r.id DESC LIMIT $2 OFFSET $3`,
      [identity.userId, limit, offset],
    );
    const totalCount = Number(total.rows[0]?.count ?? 0);
    return {
      reservations: rows.rows,
      limit,
      offset,
      total: totalCount,
      hasMore: offset + rows.rows.length < totalCount,
    };
  });

  /**
   * The verified owner confirms the account UI actually rendered the current
   * Tab link. First sighting per send publishes one staff realtime event;
   * repeats are idempotent and never notify staff again.
   */
  app.post("/api/me/reservations/:id/tab-payment-link/seen", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const allowed = await consumeRateLimit(ctx.pool, `tab-link-seen:${identity.userId}`, 60, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<{
        reference: string;
        account_seen_at: Date | null;
        last_sent_at: Date | null;
      }>(
        `SELECT r.reference, link.account_seen_at, link.last_sent_at
           FROM reservations r
           JOIN reservation_payment_links link ON link.reservation_id = r.id
          WHERE r.id = $1 AND r.guest_user_id = $2
          FOR UPDATE OF link`,
        [id, identity.userId],
      );
      const row = found.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "tab_payment_link_not_found");
      }
      if (row.account_seen_at) {
        await client.query("COMMIT");
        return { ok: true, seen: true, replay: true, accountSeenAt: row.account_seen_at };
      }
      const updated = await client.query<{ account_seen_at: Date }>(
        `UPDATE reservation_payment_links
            SET account_seen_at = now(), updated_at = now()
          WHERE reservation_id = $1 AND account_seen_at IS NULL
          RETURNING account_seen_at`,
        [id],
      );
      const seenAt = updated.rows[0]?.account_seen_at;
      if (seenAt) {
        const staffEvent = await client.query<{ id: string }>(
          `INSERT INTO domain_events (audience, resource, action, subject_id)
           VALUES ('staff', 'tab_payment_link_delivery', 'seen', $1)
           RETURNING id::text AS id`,
          [id],
        );
        await client.query(`SELECT pg_notify('siwa_domain_events', $1)`, [staffEvent.rows[0]?.id]);
        await audit(client, identity.userId, "payment.tab_link_account_seen", id, {
          reference: row.reference,
        });
      }
      await client.query("COMMIT");
      return {
        ok: true,
        seen: true,
        replay: !seenAt,
        accountSeenAt: seenAt ?? row.account_seen_at,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  /**
   * Password reauthentication issuing a hashed single-use grant (U03/U04).
   * Admin/link grants live 2 minutes, sensitive grants 5 minutes.
   */
  app.post("/api/reauth", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = reauthSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_reauth_request");
    if (parsed.data.purpose === "link" && !parsed.data.providerId) {
      return deny(reply, 400, "provider_required_for_link_grant");
    }
    if (parsed.data.purpose === "admin" && !identity.roles.includes("admin")) {
      return deny(reply, 403, "admin_required");
    }
    const allowed = await consumeRateLimit(ctx.pool, `reauth:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    try {
      await ctx.auth.api.verifyPassword({
        body: { password: parsed.data.password },
        headers: fromNodeHeaders(req.headers),
      });
    } catch {
      await audit(ctx.pool, identity.userId, "reauth.failed", identity.userId, {
        purpose: parsed.data.purpose,
      });
      return deny(reply, 403, "reauth_failed");
    }
    const ttl =
      parsed.data.purpose === "sensitive" ? REAUTH_TTL_SECONDS : PRIVILEGED_REAUTH_TTL_SECONDS;
    const token = newToken();
    await ctx.pool.query(
      `INSERT INTO reauth_grants (user_id, token_hash, purpose, provider_id, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' seconds')::interval)`,
      [
        identity.userId,
        hashToken(token),
        parsed.data.purpose,
        parsed.data.providerId ?? null,
        String(ttl),
      ],
    );
    return { grant: token, expiresIn: ttl, purpose: parsed.data.purpose };
  });

  app.post("/api/me/revoke-all-sessions", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const grant = String(req.headers["x-reauth-grant"] ?? "");
    if (
      !(await consumeReauthGrant(ctx.pool, identity.userId, grant, "sensitive", REAUTH_TTL_SECONDS))
    ) {
      return deny(reply, 403, "reauth_required");
    }
    const deleted = await ctx.pool.query(`DELETE FROM session WHERE user_id = $1`, [
      identity.userId,
    ]);
    await audit(ctx.pool, identity.userId, "security.revoke_all_sessions", identity.userId, {
      revoked: deleted.rowCount,
    });
    return { ok: true, revoked: deleted.rowCount };
  });

  /**
   * One-time first-admin claim (U06). Disabled unless the operator seeded
   * bootstrap_state from BOOTSTRAP_TOKEN_SHA256; the raw token never touches
   * the database or logs.
   */
  app.post("/api/bootstrap/claim", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const body = req.body as { token?: unknown } | null;
    const idempotencyKey = String(req.headers["idempotency-key"] ?? "");
    if (typeof body?.token !== "string" || !idempotencyKey) {
      return deny(reply, 400, "token_and_idempotency_required");
    }
    const allowed = await consumeRateLimit(ctx.pool, `bootstrap:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(6001)`);
      const state = await client.query<{
        status: string;
        token_hash: string;
        claimed_by: string | null;
        idempotency_key_hash: string | null;
      }>(
        `SELECT status, token_hash, claimed_by, idempotency_key_hash FROM bootstrap_state WHERE id = 1 FOR UPDATE`,
      );
      const row = state.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "bootstrap_disabled");
      }
      if (row.status === "claimed") {
        const replay =
          row.claimed_by === identity.userId &&
          row.idempotency_key_hash === hashToken(idempotencyKey);
        await client.query(replay ? "COMMIT" : "ROLLBACK");
        if (replay) return { ok: true, replay: true, role: "admin" };
        return deny(reply, 409, "bootstrap_already_claimed");
      }
      if (!safeHashEqual(hashToken(body.token), row.token_hash)) {
        await audit(client, identity.userId, "bootstrap.rejected", identity.userId, {
          reason: "bad_token",
        });
        await client.query("COMMIT");
        return deny(reply, 403, "invalid_bootstrap_token");
      }
      await client.query(
        `INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, 'admin', $1)
         ON CONFLICT DO NOTHING`,
        [identity.userId],
      );
      await client.query(
        `UPDATE bootstrap_state SET status = 'claimed', claimed_by = $1,
           idempotency_key_hash = $2, claimed_at = now() WHERE id = 1`,
        [identity.userId, hashToken(idempotencyKey)],
      );
      await audit(client, identity.userId, "bootstrap.claimed", identity.userId);
      await client.query("COMMIT");
      return reply.code(201).send({ ok: true, role: "admin" });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  /** Invitation acceptance (U06): verified email must match the invitation. */
  app.post("/api/invitations/accept", async (req, reply) => {
    const identity = await requireAuth(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const body = req.body as { token?: unknown; accept?: unknown } | null;
    if (body?.accept !== true || typeof body.token !== "string") {
      return deny(reply, 400, "explicit_acceptance_and_token_required");
    }
    const allowed = await consumeRateLimit(ctx.pool, `invite-accept:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const inv = await client.query<{
        id: string;
        email: string;
        role: string;
        status: string;
        expires_at: Date;
        intended_user_id: string | null;
        accepted_by: string | null;
        invited_by: string;
        created_at: Date;
      }>(`SELECT * FROM invitations WHERE token_hash = $1 FOR UPDATE`, [hashToken(body.token)]);
      const row = inv.rows[0];
      const reject = async (status: number, error: string) => {
        await audit(client, identity.userId, "invitation.rejected", row?.id ?? null, { error });
        await client.query("COMMIT");
        return deny(reply, status, error);
      };
      if (!row) return reject(404, "invitation_not_found");
      if (row.status === "suspended") return reject(409, "invitation_suspended");
      // An invitation this same account already accepted is recoverable:
      // re-asserting the role below heals any accepted-but-guest state
      // instead of leaving the account stuck as a guest forever.
      const alreadyAcceptedByMe = row.status === "accepted" && row.accepted_by === identity.userId;
      if (row.status !== "pending" && !alreadyAcceptedByMe) {
        return reject(409, "invitation_not_pending");
      }
      if (!alreadyAcceptedByMe && new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query(
          `UPDATE invitations SET status = 'expired', updated_at = now() WHERE id = $1`,
          [row.id],
        );
        await audit(client, identity.userId, "invitation.expired", row.id);
        await client.query("COMMIT");
        return deny(reply, 410, "invitation_expired");
      }
      const userRow = await client.query<{
        email: string;
        email_verified: boolean;
        created_at: Date;
      }>(`SELECT email, email_verified, created_at FROM "user" WHERE id = $1 FOR UPDATE`, [
        identity.userId,
      ]);
      const me = userRow.rows[0];
      if (!me?.email_verified) return reject(403, "email_unverified");
      // Email identity is case-insensitive: invitations are stored
      // lowercased, while provider accounts may keep mixed case. A
      // strict comparison silently left invited admins as guests.
      const normalizeEmail = (value: string) => value.trim().toLowerCase();
      if (normalizeEmail(me.email) !== normalizeEmail(row.email)) {
        return reject(403, "invitation_email_mismatch");
      }
      if (row.intended_user_id && row.intended_user_id !== identity.userId) {
        return reject(403, "invitation_bound_to_other_user");
      }
      // A pre-existing verified account with the invited email is exactly
      // who the invitation targets; the single-use token plus verified
      // email match is the proof. Never reject it for predating the
      // invitation, or existing guests can never become admin/staff.
      await client.query(
        `INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [identity.userId, row.role, row.invited_by],
      );
      const granted = await client.query(
        `SELECT 1 FROM user_roles WHERE user_id = $1 AND role = $2`,
        [identity.userId, row.role],
      );
      if (!granted.rows[0]) throw new Error("invitation_role_grant_failed");
      await client.query(
        `UPDATE invitations SET status = 'accepted', accepted_by = $1,
           accepted_at = now(), updated_at = now() WHERE id = $2`,
        [identity.userId, row.id],
      );
      await audit(
        client,
        identity.userId,
        alreadyAcceptedByMe ? "invitation.role_restored" : "invitation.accepted",
        row.id,
        { role: row.role },
      );
      await client.query("COMMIT");
      return { ok: true, role: row.role };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

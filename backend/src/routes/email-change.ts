import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PRIVILEGED_REAUTH_TTL_SECONDS, REAUTH_TTL_SECONDS } from "../auth.js";
import {
  audit,
  clientIp,
  consumeRateLimit,
  consumeReauthGrant,
  deleteUnusedReauthProofs,
  currentIdentity,
  deny,
  hashToken,
  newToken,
  requireStaff,
} from "../identity.js";
import { closeLegacySudoSessions } from "../user-trash.js";
import type { RouteContext } from "./context.js";

/**
 * Verified account email change (Instinct #68), the edit-profile flow.
 *
 * Request: an admin may request a change for any team account, a staff
 * member only for their own (viewer is read-only, mirroring profile
 * edit). The request is gated by a single-use reauth grant bound to
 * action 'change_email' + the target subject: purpose 'admin' for an
 * admin actor, 'sensitive' for staff self-service (password only since 0044). Nothing about the account changes at request time: a
 * hashed, expiring, single-use token is mailed to the NEW address
 * through the direct auth mailer, so the raw token never enters the
 * email outbox or the audit log, and it is never returned to the
 * requester (an admin must not be able to confirm a staff change).
 *
 * Confirm: presenting the token proves ownership of the new mailbox,
 * so no session is required (the mailbox may be opened signed out);
 * a live session for a different account is refused without burning
 * the token. Confirmation applies the email with email_verified=true,
 * mirrors profiles.email, and revokes the target's sessions, unused
 * reauth grants/challenges and other pending requests: the email is
 * the sign-in and recovery identifier, so old sessions must not ride
 * through an identifier change.
 *
 * Username-only team accounts have no mailbox: they are refused with
 * username_account_no_email instead of converting their reserved
 * .invalid identifier into a sign-in email behind their back.
 */

export const EMAIL_CHANGE_TTL_SECONDS = 60 * 60;

const requestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

const confirmSchema = z
  .object({
    token: z.string().min(32).max(256),
  })
  .strict();

interface TargetRow {
  id: string;
  email: string;
  disabled_at: Date | null;
  deleted_at: Date | null;
  credential_kind: "username" | "email" | null;
}

export function registerEmailChangeRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post("/api/admin/users/:id/email-change", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const isAdmin = identity.roles.includes("admin");
    const reject = async (status: number, error: string, detail: Record<string, unknown> = {}) => {
      await audit(ctx.pool, identity.userId, "account.email_change_rejected", id, {
        reason: error,
        self: id === identity.userId,
        ...detail,
      });
      return deny(reply, status, error);
    };
    if (!isAdmin && id !== identity.userId) {
      return reject(403, "profile_edit_forbidden");
    }
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return reject(400, "invalid_email");
    const newEmail = parsed.data.email;
    if (newEmail.endsWith(".invalid")) return reject(400, "invalid_email");
    // Mail must really deliver: without a provider the token could
    // never reach the new mailbox, so refuse before burning the grant
    // instead of recording a request nobody can confirm.
    if (!ctx.authMailerConfigured) return reject(503, "email_provider_not_configured");
    const allowedActor = await consumeRateLimit(
      ctx.pool,
      `email-change-request:${identity.userId}`,
      5,
      3600,
    );
    const allowedTarget = await consumeRateLimit(ctx.pool, `email-change-target:${id}`, 5, 3600);
    if (!allowedActor || !allowedTarget) return reject(429, "rate_limited");

    const grant = String(req.headers["x-reauth-grant"] ?? "");
    const purpose = isAdmin ? "admin" : "sensitive";
    const grantMaxAge = isAdmin ? PRIVILEGED_REAUTH_TTL_SECONDS : REAUTH_TTL_SECONDS;

    const client = await ctx.pool.connect();
    let pending: { id: string; expiresAt: Date } | null = null;
    let rawToken = "";
    try {
      await client.query("BEGIN");
      // Serialize against a concurrent confirm/request for the same
      // new address so case-insensitive uniqueness cannot race.
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 68))`, [newEmail]);
      const target = await client.query<TargetRow>(
        `SELECT u.id, u.email, u.disabled_at, u.deleted_at, tc.credential_kind
           FROM "user" u
           LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1
            AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id)
          FOR UPDATE OF u`,
        [id],
      );
      const row = target.rows[0];
      const rejectTx = async (status: number, error: string) => {
        await audit(client, identity.userId, "account.email_change_rejected", id, {
          reason: error,
          self: id === identity.userId,
          newEmail,
        });
        await client.query("COMMIT");
        return deny(reply, status, error);
      };
      if (!row) return await rejectTx(404, "team_profile_not_found");
      if (row.credential_kind === "username") {
        return await rejectTx(409, "username_account_no_email");
      }
      if (row.deleted_at) return await rejectTx(409, "user_in_trash");
      if (row.disabled_at) return await rejectTx(409, "account_disabled");
      if (row.email.trim().toLowerCase() === newEmail) {
        return await rejectTx(409, "email_unchanged");
      }
      const taken = await client.query(
        `SELECT 1 FROM "user" WHERE lower(email) = $1 AND id <> $2 LIMIT 1`,
        [newEmail, id],
      );
      if (taken.rowCount) return await rejectTx(409, "email_in_use");
      // Validation passed; only now spend the bound grant, inside the
      // same transaction that creates the pending request.
      const consumed = await consumeReauthGrant(
        client,
        identity.userId,
        grant,
        purpose,
        grantMaxAge,
        identity.sessionId,
        {
          action: "change_email",
          subjectId: id,
        },
      );
      if (!consumed) return await rejectTx(403, "reauth_required");
      await client.query(
        `UPDATE email_change_requests SET status = 'superseded'
          WHERE user_id = $1 AND status = 'pending'`,
        [id],
      );
      rawToken = newToken();
      const inserted = await client.query<{ id: string; expires_at: Date }>(
        `INSERT INTO email_change_requests
           (user_id, requested_by, previous_email, new_email, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' seconds')::interval)
         RETURNING id, expires_at`,
        [
          id,
          identity.userId,
          row.email,
          newEmail,
          hashToken(rawToken),
          String(EMAIL_CHANGE_TTL_SECONDS),
        ],
      );
      pending = { id: inserted.rows[0]!.id, expiresAt: inserted.rows[0]!.expires_at };
      await audit(client, identity.userId, "account.email_change_requested", id, {
        requestId: pending.id,
        previousEmail: row.email,
        newEmail,
        self: id === identity.userId,
        expiresAt: pending.expiresAt.toISOString(),
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    if (!pending) throw new Error("email_change_request_missing");

    // Direct provider mail to the NEW address only. The landing page
    // POSTs the token back; a bare GET never confirms, so mail
    // scanners/prefetch cannot burn or apply the change.
    const url = `${ctx.config.appOrigin}/auth/email-change?token=${encodeURIComponent(rawToken)}`;
    try {
      await ctx.authMailer({ kind: "change-email", to: newEmail, url });
    } catch {
      await ctx.pool.query(
        `UPDATE email_change_requests SET status = 'failed'
          WHERE id = $1 AND status = 'pending'`,
        [pending.id],
      );
      await audit(ctx.pool, identity.userId, "account.email_change_rejected", id, {
        reason: "email_delivery_failed",
        requestId: pending.id,
        newEmail,
      });
      return deny(reply, 502, "email_delivery_failed");
    }
    return reply.code(202).send({
      ok: true,
      status: "pending_verification",
      email: newEmail,
      expiresAt: pending.expiresAt.toISOString(),
    });
  });

  app.post("/api/email-change/confirm", async (req, reply) => {
    const parsed = confirmSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_email_change_token");
    const allowed = await consumeRateLimit(
      ctx.pool,
      `email-change-confirm:${clientIp(req)}`,
      20,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    // Optional session: anonymous mailbox confirmation is the normal
    // path, but a session belonging to someone else must not spend
    // the token.
    const identity = await currentIdentity(ctx.auth, ctx.pool, req);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      // Peek (unlocked) only to take the same advisory lock the
      // request path takes before any row lock; lock order stays
      // advisory -> request row -> user row in both paths.
      const peek = await client.query<{ new_email: string }>(
        `SELECT new_email FROM email_change_requests WHERE token_hash = $1`,
        [hashToken(parsed.data.token)],
      );
      if (peek.rows[0]) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 68))`, [
          peek.rows[0].new_email,
        ]);
      }
      const found = await client.query<{
        id: string;
        user_id: string;
        requested_by: string | null;
        previous_email: string;
        new_email: string;
        status: string;
        expires_at: Date;
      }>(
        `SELECT id, user_id, requested_by, previous_email, new_email, status, expires_at
           FROM email_change_requests WHERE token_hash = $1 FOR UPDATE`,
        [hashToken(parsed.data.token)],
      );
      const row = found.rows[0];
      const rejectTx = async (status: number, error: string) => {
        await audit(
          client,
          identity?.userId ?? null,
          "account.email_change_rejected",
          row?.user_id ?? null,
          {
            reason: error,
            ...(row ? { requestId: row.id, newEmail: row.new_email } : {}),
          },
        );
        await client.query("COMMIT");
        return deny(reply, status, error);
      };
      if (!row) return await rejectTx(404, "email_change_not_found");
      if (identity && identity.userId !== row.user_id) {
        return await rejectTx(403, "email_change_session_mismatch");
      }
      if (row.status === "confirmed") return await rejectTx(409, "email_change_already_confirmed");
      if (row.status !== "pending") return await rejectTx(409, "email_change_not_pending");
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query(`UPDATE email_change_requests SET status = 'expired' WHERE id = $1`, [
          row.id,
        ]);
        return await rejectTx(410, "email_change_expired");
      }
      const target = await client.query<TargetRow>(
        `SELECT u.id, u.email, u.disabled_at, u.deleted_at, tc.credential_kind
           FROM "user" u
           LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1 FOR UPDATE OF u`,
        [row.user_id],
      );
      const user = target.rows[0];
      if (!user) return await rejectTx(404, "team_profile_not_found");
      if (user.credential_kind === "username") {
        return await rejectTx(409, "username_account_no_email");
      }
      if (user.deleted_at) return await rejectTx(409, "user_in_trash");
      if (user.disabled_at) return await rejectTx(409, "account_disabled");
      // The account moved since the request (another confirmed
      // change): this stale link must not silently overwrite it.
      if (user.email.trim().toLowerCase() !== row.previous_email.trim().toLowerCase()) {
        await client.query(`UPDATE email_change_requests SET status = 'superseded' WHERE id = $1`, [
          row.id,
        ]);
        return await rejectTx(409, "email_change_stale");
      }
      const taken = await client.query(
        `SELECT 1 FROM "user" WHERE lower(email) = $1 AND id <> $2 LIMIT 1`,
        [row.new_email, row.user_id],
      );
      if (taken.rowCount) return await rejectTx(409, "email_in_use");

      await client.query(
        `UPDATE "user" SET email = $2, email_verified = true, updated_at = now() WHERE id = $1`,
        [row.user_id, row.new_email],
      );
      await client.query(
        `INSERT INTO profiles (id, email) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, updated_at = now()`,
        [row.user_id, row.new_email],
      );
      await client.query(
        `UPDATE email_change_requests
            SET status = 'confirmed', confirmed_at = now() WHERE id = $1`,
        [row.id],
      );
      await client.query(
        `UPDATE email_change_requests SET status = 'superseded'
          WHERE user_id = $1 AND status = 'pending' AND id <> $2`,
        [row.user_id, row.id],
      );
      await closeLegacySudoSessions(client, {
        userId: row.user_id,
        reason: "session_revocation",
      });
      await deleteUnusedReauthProofs(client, row.user_id);
      const sessions = await client.query(`DELETE FROM session WHERE user_id = $1`, [row.user_id]);
      await audit(client, row.user_id, "account.email_changed", row.user_id, {
        requestId: row.id,
        previousEmail: row.previous_email,
        newEmail: row.new_email,
        requestedBy: row.requested_by,
        confirmedWithSession: identity !== null,
        sessionsRevoked: sessions.rowCount ?? 0,
      });
      await client.query("COMMIT");
      return {
        ok: true,
        email: row.new_email,
        emailVerified: true,
        sessionsRevoked: sessions.rowCount ?? 0,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

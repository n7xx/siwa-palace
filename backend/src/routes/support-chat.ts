import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  audit,
  clientIp,
  consumeRateLimit,
  deny,
  requireDashboardRead,
  requireStaff,
  requireVerified,
  type Identity,
} from "../identity.js";
import { parsePagination } from "../pagination.js";
import { denyValidation, isUuid } from "../validation.js";
import type { RouteContext } from "./context.js";

/**
 * Text-only support chat: one conversation per verified customer account,
 * answered by any verified staff/admin from the dashboard inbox.
 *
 * Boundaries:
 * - Customer routes never take a conversation id; the conversation is
 *   resolved from the session user, so there is no id to tamper with.
 * - Inbox reads require a verified dashboard session (viewer included);
 *   sends, read cursors, status changes and soft deletion require
 *   staff/admin, so a viewer is refused with viewer_read_only.
 * - Deleted conversations are retained for audit but excluded from every
 *   customer, guest and inbox query; guest token/contact details are
 *   scrubbed in the delete transaction.
 * - Bodies are plain text (strict schema, no attachment fields), trimmed,
 *   1..2000 chars, no control characters besides newline/tab.
 * - Sends are idempotent per (sender, clientRequestId) and rate limited
 *   per user and per client IP; reads are rate limited too.
 * - Realtime invalidation rides domain_events with no message content:
 *   staff audience resource `support_inbox`, customer audience (recipient
 *   bound) resource `support_chat`. Polling the GET routes is the fallback.
 */

export const SUPPORT_MESSAGE_MAX_CHARS = 2000;
// Control characters other than \n and \t have no place in a text message
// and can smuggle terminal/log escapes into staff tooling.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export const supportMessageSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(1)
      .max(SUPPORT_MESSAGE_MAX_CHARS)
      .refine((value) => !CONTROL_CHARS.test(value), { message: "control_characters" }),
    clientRequestId: z.string().uuid().optional(),
  })
  .strict();

export const guestSupportMessageSchema = supportMessageSchema
  .extend({
    name: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().email().max(254).optional(),
    nationality: z.string().trim().min(1).max(80).optional(),
    captchaToken: z.string().min(1).max(4096).optional(),
  })
  .strict();

export function hashGuestSupportToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const readSchema = z
  .object({ upToSeq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional() })
  .strict();

const statusSchema = z.object({ status: z.enum(["open", "closed"]) }).strict();

interface ConversationRow {
  id: string;
  customer_user_id: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
  guest_last_read_seq?: string;
  status: "open" | "closed";
  last_message_at: Date | null;
  last_message_seq: string;
  created_at: Date;
  updated_at: Date;
}

interface MessageRow {
  id: string;
  seq: string;
  conversation_id: string;
  sender_user_id: string | null;
  sender_role: "customer" | "staff";
  body: string;
  reservation_id?: string | null;
  created_at: Date;
}

function publicConversation(row: ConversationRow) {
  return {
    id: row.id,
    status: row.status,
    lastMessageAt: row.last_message_at,
    lastMessageSeq: Number(row.last_message_seq),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function publicMessage(row: MessageRow) {
  return {
    id: row.id,
    seq: Number(row.seq),
    conversationId: row.conversation_id,
    senderRole: row.sender_role,
    body: row.body,
    reservationId: row.reservation_id ?? null,
    createdAt: row.created_at,
  };
}

async function emitEvent(
  client: PoolClient,
  audience: "staff" | "customer",
  resource: "support_inbox" | "support_chat",
  action: "created" | "updated" | "seen",
  conversationId: string,
  recipientUserId?: string,
): Promise<void> {
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO domain_events (audience, resource, action, subject_id, recipient_user_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id::text AS id`,
    [audience, resource, action, conversationId, recipientUserId ?? null],
  );
  await client.query(`SELECT pg_notify('siwa_domain_events', $1)`, [inserted.rows[0]?.id]);
}

async function unreadCount(
  db: Pick<PoolClient, "query">,
  conversationId: string,
  userId: string,
  counterRole: "customer" | "staff",
): Promise<number> {
  const result = await db.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM support_messages m
      WHERE m.conversation_id = $1
        AND m.sender_role = $3
        AND m.seq > COALESCE(
          (SELECT last_read_seq FROM support_conversation_reads
            WHERE conversation_id = $1 AND user_id = $2), 0)`,
    [conversationId, userId, counterRole],
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function listMessages(
  db: Pick<PoolClient, "query">,
  conversationId: string,
  limit: number,
  beforeSeq?: number,
): Promise<{ messages: ReturnType<typeof publicMessage>[]; hasMore: boolean }> {
  const rows = await db.query<MessageRow>(
    `SELECT id, seq::text AS seq, conversation_id, sender_user_id, sender_role, body, reservation_id, created_at
       FROM support_messages
      WHERE conversation_id = $1 AND ($3::bigint IS NULL OR seq < $3)
      ORDER BY seq DESC LIMIT $2`,
    [conversationId, limit + 1, beforeSeq ?? null],
  );
  const hasMore = rows.rows.length > limit;
  const page = rows.rows.slice(0, limit).reverse();
  return { messages: page.map(publicMessage), hasMore };
}

function parseBeforeSeq(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return parsed;
}

/**
 * Insert one message inside an open transaction. The conversation row is
 * locked by the caller, so last_message_seq updates cannot interleave.
 * Returns the stored row and whether this call was an idempotent replay.
 */
async function insertMessage(
  client: PoolClient,
  conversation: ConversationRow,
  identity: Identity | null,
  senderRole: "customer" | "staff",
  body: string,
  clientRequestId?: string,
  reservationId?: string,
): Promise<{ message: MessageRow; replay: boolean }> {
  if (clientRequestId) {
    const existing = identity
      ? await client.query<MessageRow>(
          `SELECT id, seq::text AS seq, conversation_id, sender_user_id, sender_role, body, reservation_id, created_at
             FROM support_messages
            WHERE sender_user_id = $1 AND client_request_id = $2`,
          [identity.userId, clientRequestId],
        )
      : await client.query<MessageRow>(
          `SELECT id, seq::text AS seq, conversation_id, sender_user_id, sender_role, body, reservation_id, created_at
             FROM support_messages
            WHERE conversation_id = $1 AND sender_user_id IS NULL AND client_request_id = $2`,
          [conversation.id, clientRequestId],
        );
    const found = existing.rows[0];
    if (found) {
      if (found.conversation_id !== conversation.id) {
        // Same request id reused against another conversation is a client
        // bug; never leak or move the original message.
        throw Object.assign(new Error("client_request_id_reused"), { statusCode: 409 });
      }
      return { message: found, replay: true };
    }
  }
  const inserted = await client.query<MessageRow>(
    `INSERT INTO support_messages
       (conversation_id, sender_user_id, sender_role, body, client_request_id, reservation_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, seq::text AS seq, conversation_id, sender_user_id, sender_role, body, reservation_id, created_at`,
    [
      conversation.id,
      identity?.userId ?? null,
      senderRole,
      body,
      clientRequestId ?? null,
      reservationId ?? null,
    ],
  );
  const message = inserted.rows[0] as MessageRow;
  await client.query(
    `UPDATE support_conversations
        SET status = 'open', last_message_at = $2, last_message_seq = $3, updated_at = now()
      WHERE id = $1`,
    [conversation.id, message.created_at, message.seq],
  );
  if (!identity) return { message, replay: false };
  // The sender has by definition read up to their own message.
  await client.query(
    `INSERT INTO support_conversation_reads (conversation_id, user_id, last_read_seq)
     VALUES ($1, $2, $3)
     ON CONFLICT (conversation_id, user_id) DO UPDATE
       SET last_read_seq = GREATEST(support_conversation_reads.last_read_seq, EXCLUDED.last_read_seq),
           updated_at = now()`,
    [conversation.id, identity.userId, message.seq],
  );
  return { message, replay: false };
}

async function markRead(
  client: PoolClient,
  conversation: ConversationRow,
  userId: string,
  upToSeq?: number,
): Promise<{ lastReadSeq: number; advanced: boolean }> {
  const before = await client.query<{ last_read_seq: string }>(
    `SELECT last_read_seq::text AS last_read_seq FROM support_conversation_reads
      WHERE conversation_id = $1 AND user_id = $2`,
    [conversation.id, userId],
  );
  const previous = Number(before.rows[0]?.last_read_seq ?? 0);
  const target = Math.min(
    upToSeq ?? Number(conversation.last_message_seq),
    Number(conversation.last_message_seq),
  );
  await client.query(
    `INSERT INTO support_conversation_reads (conversation_id, user_id, last_read_seq)
     VALUES ($1, $2, $3)
     ON CONFLICT (conversation_id, user_id) DO UPDATE
       SET last_read_seq = GREATEST(support_conversation_reads.last_read_seq, EXCLUDED.last_read_seq),
           updated_at = now()`,
    [conversation.id, userId, target],
  );
  const row = await client.query<{ last_read_seq: string }>(
    `SELECT last_read_seq::text AS last_read_seq FROM support_conversation_reads
      WHERE conversation_id = $1 AND user_id = $2`,
    [conversation.id, userId],
  );
  const lastReadSeq = Number(row.rows[0]?.last_read_seq ?? target);
  return { lastReadSeq, advanced: lastReadSeq > previous };
}

export function registerSupportChatRoutes(app: FastifyInstance, ctx: RouteContext): void {
  // ---------- Verified customer ----------
  app.get("/api/me/support-chat", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const query = req.query as { limit?: string; beforeSeq?: string };
    const beforeSeq = parseBeforeSeq(query.beforeSeq);
    if (beforeSeq === null) return deny(reply, 400, "invalid_cursor");
    const { limit } = parsePagination(query, 50);
    const found = await ctx.pool.query<ConversationRow>(
      `SELECT id, customer_user_id, status, last_message_at,
              last_message_seq::text AS last_message_seq, created_at, updated_at
         FROM support_conversations WHERE customer_user_id = $1 AND deleted_at IS NULL`,
      [identity.userId],
    );
    const conversation = found.rows[0];
    if (!conversation) {
      return { conversation: null, messages: [], unreadCount: 0, hasMore: false };
    }
    const [page, unread] = await Promise.all([
      listMessages(ctx.pool, conversation.id, limit, beforeSeq),
      unreadCount(ctx.pool, conversation.id, identity.userId, "staff"),
    ]);
    return {
      conversation: publicConversation(conversation),
      messages: page.messages,
      unreadCount: unread,
      hasMore: page.hasMore,
    };
  });

  app.get("/api/me/support-chat/unread-count", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const result = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM support_conversations c
         JOIN support_messages m ON m.conversation_id = c.id AND m.sender_role = 'staff'
        WHERE c.customer_user_id = $1 AND c.deleted_at IS NULL
          AND m.seq > COALESCE(
            (SELECT last_read_seq FROM support_conversation_reads
              WHERE conversation_id = c.id AND user_id = $1), 0)`,
      [identity.userId],
    );
    return { unreadCount: Number(result.rows[0]?.count ?? 0) };
  });

  app.post("/api/me/support-chat/messages", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = supportMessageSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_support_message", parsed.error);
    const [userAllowed, ipAllowed] = await Promise.all([
      consumeRateLimit(ctx.pool, `support-chat:customer:${identity.userId}`, 30, 300),
      consumeRateLimit(ctx.pool, `support-chat:customer-ip:${clientIp(req)}`, 60, 300),
    ]);
    if (!userAllowed || !ipAllowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO support_conversations (customer_user_id) VALUES ($1)
         ON CONFLICT (customer_user_id) WHERE customer_user_id IS NOT NULL AND deleted_at IS NULL
         DO NOTHING`,
        [identity.userId],
      );
      const found = await client.query<ConversationRow>(
        `SELECT id, customer_user_id, status, last_message_at,
                last_message_seq::text AS last_message_seq, created_at, updated_at
           FROM support_conversations WHERE customer_user_id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [identity.userId],
      );
      const conversation = found.rows[0] as ConversationRow;
      const { message, replay } = await insertMessage(
        client,
        conversation,
        identity,
        "customer",
        parsed.data.body,
        parsed.data.clientRequestId,
      );
      if (!replay) {
        // Staff get a notifiable created event; the customer's other tabs
        // get a quiet updated event so they refetch without a badge bump.
        await emitEvent(client, "staff", "support_inbox", "created", conversation.id);
        await emitEvent(
          client,
          "customer",
          "support_chat",
          "updated",
          conversation.id,
          identity.userId,
        );
      }
      await client.query("COMMIT");
      return reply.code(replay ? 200 : 201).send({
        message: publicMessage(message),
        conversationId: conversation.id,
        replay,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { statusCode?: number }).statusCode === 409) {
        return deny(reply, 409, "client_request_id_reused");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/me/support-chat/read", async (req, reply) => {
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = readSchema.safeParse(req.body ?? {});
    if (!parsed.success) return denyValidation(reply, 400, "invalid_read_request", parsed.error);
    const allowed = await consumeRateLimit(
      ctx.pool,
      `support-chat-read:${identity.userId}`,
      120,
      60,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<ConversationRow>(
        `SELECT id, customer_user_id, status, last_message_at,
                last_message_seq::text AS last_message_seq, created_at, updated_at
           FROM support_conversations WHERE customer_user_id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [identity.userId],
      );
      const conversation = found.rows[0];
      if (!conversation) {
        await client.query("COMMIT");
        return { ok: true, unreadCount: 0, lastReadSeq: 0 };
      }
      const { lastReadSeq, advanced } = await markRead(
        client,
        conversation,
        identity.userId,
        parsed.data.upToSeq,
      );
      if (advanced) {
        await emitEvent(client, "staff", "support_inbox", "seen", conversation.id);
        await emitEvent(
          client,
          "customer",
          "support_chat",
          "seen",
          conversation.id,
          identity.userId,
        );
      }
      const unread = await unreadCount(client, conversation.id, identity.userId, "staff");
      await client.query("COMMIT");
      return { ok: true, unreadCount: unread, lastReadSeq };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // ---------- Guest (optional name/email, token-owned thread) ----------
  const guestConversation = async (token: unknown) => {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const found = await ctx.pool.query<ConversationRow>(
      `SELECT id, customer_user_id, guest_name, guest_email, guest_last_read_seq::text AS guest_last_read_seq, status, last_message_at,
              last_message_seq::text AS last_message_seq, created_at, updated_at
         FROM support_conversations WHERE guest_token_hash = $1 AND deleted_at IS NULL`,
      [hashGuestSupportToken(token)],
    );
    return found.rows[0] ?? null;
  };

  app.get("/api/support-chat/guest", async (req, reply) => {
    const conversation = await guestConversation(req.headers["x-support-guest-token"]);
    if (!conversation) return deny(reply, 404, "support_conversation_not_found");
    const query = req.query as { limit?: string; beforeSeq?: string };
    const beforeSeq = parseBeforeSeq(query.beforeSeq);
    if (beforeSeq === null) return deny(reply, 400, "invalid_cursor");
    const { limit } = parsePagination(query, 50);
    const page = await listMessages(ctx.pool, conversation.id, limit, beforeSeq);
    const unreadResult = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM support_messages
        WHERE conversation_id = $1 AND sender_role = 'staff' AND seq > $2`,
      [conversation.id, Number(conversation.guest_last_read_seq ?? 0)],
    );
    return {
      conversation: publicConversation(conversation),
      messages: page.messages,
      unreadCount: Number(unreadResult.rows[0]?.count ?? 0),
      hasMore: page.hasMore,
    };
  });

  app.post("/api/support-chat/guest/messages", async (req, reply) => {
    const parsed = guestSupportMessageSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_support_message", parsed.error);
    const ip = clientIp(req);
    const allowed = await consumeRateLimit(ctx.pool, `support-chat:guest-ip:${ip}`, 20, 300);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const suppliedToken = req.headers["x-support-guest-token"];
    let conversation = await guestConversation(suppliedToken);
    let guestToken: string | undefined;
    if (!conversation) {
      if (suppliedToken) return deny(reply, 404, "support_conversation_not_found");
      if (!ctx.captchaVerifier) return deny(reply, 503, "captcha_not_configured");
      if (!parsed.data.captchaToken) return deny(reply, 400, "captcha_required");
      const captchaOk = await ctx.captchaVerifier(parsed.data.captchaToken, ip).catch(() => false);
      if (!captchaOk) return deny(reply, 403, "captcha_failed");
      guestToken = randomBytes(32).toString("base64url");
    }
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      if (!conversation) {
        const inserted = await client.query<ConversationRow>(
          `INSERT INTO support_conversations (guest_token_hash, guest_name, guest_email, guest_nationality)
           VALUES ($1, $2, $3, $4)
           RETURNING id, customer_user_id, guest_name, guest_email, guest_last_read_seq::text AS guest_last_read_seq, status, last_message_at,
                     last_message_seq::text AS last_message_seq, created_at, updated_at`,
          [
            hashGuestSupportToken(guestToken as string),
            parsed.data.name ?? null,
            parsed.data.email ?? null,
            parsed.data.nationality ?? null,
          ],
        );
        conversation = inserted.rows[0] as ConversationRow;
      } else {
        const locked = await client.query<ConversationRow>(
          `SELECT id, customer_user_id, guest_name, guest_email, guest_last_read_seq::text AS guest_last_read_seq, status, last_message_at,
                  last_message_seq::text AS last_message_seq, created_at, updated_at
             FROM support_conversations WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [conversation.id],
        );
        conversation = locked.rows[0] as ConversationRow;
        if (parsed.data.name || parsed.data.email || parsed.data.nationality) {
          await client.query(
            `UPDATE support_conversations
                SET guest_name = COALESCE($2, guest_name),
                    guest_email = COALESCE($3, guest_email),
                    guest_nationality = COALESCE($4, guest_nationality), updated_at = now()
              WHERE id = $1`,
            [
              conversation.id,
              parsed.data.name ?? null,
              parsed.data.email ?? null,
              parsed.data.nationality ?? null,
            ],
          );
        }
      }
      const { message, replay } = await insertMessage(
        client,
        conversation,
        null,
        "customer",
        parsed.data.body,
        parsed.data.clientRequestId,
      );
      if (!replay) await emitEvent(client, "staff", "support_inbox", "created", conversation.id);
      await client.query("COMMIT");
      return reply.code(replay ? 200 : 201).send({
        message: publicMessage(message),
        conversationId: conversation.id,
        replay,
        ...(guestToken ? { guestToken } : {}),
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { statusCode?: number }).statusCode === 409) {
        return deny(reply, 409, "client_request_id_reused");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/support-chat/guest/read", async (req, reply) => {
    const conversation = await guestConversation(req.headers["x-support-guest-token"]);
    if (!conversation) return deny(reply, 404, "support_conversation_not_found");
    const parsed = readSchema.safeParse(req.body ?? {});
    if (!parsed.success) return denyValidation(reply, 400, "invalid_read_request", parsed.error);
    const target = Math.min(
      parsed.data.upToSeq ?? Number(conversation.last_message_seq),
      Number(conversation.last_message_seq),
    );
    await ctx.pool.query(
      `UPDATE support_conversations
          SET guest_last_read_seq = GREATEST(guest_last_read_seq, $2), updated_at = now()
        WHERE id = $1`,
      [conversation.id, target],
    );
    return { ok: true, unreadCount: 0, lastReadSeq: target };
  });

  // ---------- Staff / admin inbox ----------
  // ---------- Booking guest message (staff starts the thread) ----------
  // The dashboard had no way to message a guest who never opened support
  // chat. Staff open the booking, write, and the message lands in the
  // guest account support conversation tagged with the reservation.
  interface BookingGuestRow {
    id: string;
    reference: string;
    guest_name: string;
    guest_email: string | null;
    customer_user_id: string | null;
  }
  const findBookingGuest = async (
    db: Pick<PoolClient, "query">,
    idOrReference: string,
  ): Promise<BookingGuestRow | null> => {
    const found = await db.query<BookingGuestRow>(
      `SELECT r.id, r.reference, r.guest_name, r.guest_email,
              COALESCE(r.guest_user_id, u.id) AS customer_user_id
         FROM reservations r
         LEFT JOIN "user" u
           ON r.guest_user_id IS NULL
          AND r.guest_email IS NOT NULL
          AND lower(u.email) = lower(r.guest_email)
          AND u.email_verified = true
        WHERE r.id = $1 OR r.reference = $1
        LIMIT 1`,
      [idOrReference],
    );
    return found.rows[0] ?? null;
  };

  app.get("/api/admin/reservations/:id/messages", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const booking = await findBookingGuest(ctx.pool, id);
    if (!booking) return deny(reply, 404, "reservation_not_found");
    const rows = await ctx.pool.query<MessageRow>(
      `SELECT id, seq::text AS seq, conversation_id, sender_user_id, sender_role, body,
              reservation_id, created_at
         FROM support_messages
        WHERE reservation_id = $1
        ORDER BY seq ASC LIMIT 200`,
      [booking.id],
    );
    return {
      reservationId: booking.id,
      reference: booking.reference,
      guestName: booking.guest_name,
      guestEmail: booking.guest_email ?? "",
      accountLinked: booking.customer_user_id !== null,
      messages: rows.rows.map(publicMessage),
    };
  });

  app.post("/api/admin/reservations/:id/messages", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = supportMessageSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_support_message", parsed.error);
    const [userAllowed, ipAllowed] = await Promise.all([
      consumeRateLimit(ctx.pool, `support-chat:staff:${identity.userId}`, 120, 300),
      consumeRateLimit(ctx.pool, `support-chat:staff-ip:${clientIp(req)}`, 120, 300),
    ]);
    if (!userAllowed || !ipAllowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const booking = await findBookingGuest(client, id);
      if (!booking) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      if (!booking.customer_user_id) {
        await client.query("ROLLBACK");
        return deny(reply, 422, "guest_account_not_found");
      }
      if (booking.customer_user_id === identity.userId) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "support_self_reply_forbidden");
      }
      await client.query(
        `INSERT INTO support_conversations (customer_user_id) VALUES ($1)
         ON CONFLICT (customer_user_id) WHERE customer_user_id IS NOT NULL AND deleted_at IS NULL
         DO NOTHING`,
        [booking.customer_user_id],
      );
      const found = await client.query<ConversationRow>(
        `SELECT id, customer_user_id, status, last_message_at,
                last_message_seq::text AS last_message_seq, created_at, updated_at
           FROM support_conversations WHERE customer_user_id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [booking.customer_user_id],
      );
      const conversation = found.rows[0] as ConversationRow;
      const { message, replay } = await insertMessage(
        client,
        conversation,
        identity,
        "staff",
        parsed.data.body,
        parsed.data.clientRequestId,
        booking.id,
      );
      if (!replay) {
        await emitEvent(
          client,
          "customer",
          "support_chat",
          "created",
          conversation.id,
          booking.customer_user_id,
        );
        await emitEvent(client, "staff", "support_inbox", "updated", conversation.id);
        await audit(client, identity.userId, "support_chat.booking_message_sent", conversation.id, {
          messageSeq: Number(message.seq),
          reservationId: booking.id,
          reservationReference: booking.reference,
        });
      }
      await client.query("COMMIT");
      return reply.code(replay ? 200 : 201).send({
        message: publicMessage(message),
        conversationId: conversation.id,
        reservationId: booking.id,
        reference: booking.reference,
        replay,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { statusCode?: number }).statusCode === 409) {
        return deny(reply, 409, "client_request_id_reused");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  // Reply to a contact-form message from the dashboard: when the sender
  // email belongs to a verified account the reply lands in that account's
  // support chat (linked to their booking when its reference is in the
  // message and the booking is theirs), and the same text is always queued
  // as a no-reply email. No account still gets the email reply.
  app.post("/api/admin/contact-messages/:id/reply", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 404, "message_not_found");
    const parsed = supportMessageSchema
      .extend({ clientRequestId: z.string().uuid() })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_support_message", parsed.error);
    const [userAllowed, ipAllowed] = await Promise.all([
      consumeRateLimit(ctx.pool, `contact-reply:staff:${identity.userId}`, 60, 300),
      consumeRateLimit(ctx.pool, `contact-reply:staff-ip:${clientIp(req)}`, 60, 300),
    ]);
    if (!userAllowed || !ipAllowed) return deny(reply, 429, "rate_limited");
    const dedupeKey = `contact_message_reply:${parsed.data.clientRequestId}`;
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<{
        id: string;
        name: string;
        email: string;
        subject: string;
        message: string;
        customer_user_id: string | null;
      }>(
        `SELECT cm.id, cm.name, cm.email, cm.subject, cm.message,
                (SELECT u.id FROM "user" u
                  WHERE lower(u.email) = lower(cm.email) AND u.email_verified = true
                  LIMIT 1) AS customer_user_id
           FROM contact_messages cm WHERE cm.id = $1 FOR UPDATE`,
        [id],
      );
      const contact = found.rows[0];
      if (!contact) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "message_not_found");
      }
      const priorEmail = await client.query<{ id: string }>(
        `SELECT id FROM email_outbox WHERE dedupe_key = $1`,
        [dedupeKey],
      );
      if (priorEmail.rows[0]) {
        await client.query("COMMIT");
        return {
          ok: true,
          replay: true,
          accountLinked:
            contact.customer_user_id !== null && contact.customer_user_id !== identity.userId,
          emailQueued: true,
        };
      }
      const references = [
        ...new Set(
          `${contact.subject} ${contact.message}`.toUpperCase().match(/SP-[A-Z0-9]{6,}/g) ?? [],
        ),
      ];
      let booking: { id: string; reference: string } | null = null;
      if (references.length) {
        const rows = await client.query<{ id: string; reference: string }>(
          `SELECT id, reference FROM reservations
            WHERE reference = ANY($1)
              AND (lower(guest_email) = lower($2) OR ($3::text IS NOT NULL AND guest_user_id = $3))
            LIMIT 1`,
          [references, contact.email, contact.customer_user_id],
        );
        booking = rows.rows[0] ?? null;
      }
      const customerUserId =
        contact.customer_user_id && contact.customer_user_id !== identity.userId
          ? contact.customer_user_id
          : null;
      let conversationId: string | null = null;
      if (customerUserId) {
        await client.query(
          `INSERT INTO support_conversations (customer_user_id) VALUES ($1)
           ON CONFLICT (customer_user_id) WHERE customer_user_id IS NOT NULL AND deleted_at IS NULL
           DO NOTHING`,
          [customerUserId],
        );
        const conv = await client.query<ConversationRow>(
          `SELECT id, customer_user_id, status, last_message_at,
                  last_message_seq::text AS last_message_seq, created_at, updated_at
             FROM support_conversations WHERE customer_user_id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [customerUserId],
        );
        const conversation = conv.rows[0] as ConversationRow;
        conversationId = conversation.id;
        const { replay } = await insertMessage(
          client,
          conversation,
          identity,
          "staff",
          parsed.data.body,
          parsed.data.clientRequestId,
          booking?.id,
        );
        if (!replay) {
          await emitEvent(
            client,
            "customer",
            "support_chat",
            "created",
            conversation.id,
            customerUserId,
          );
          await emitEvent(client, "staff", "support_inbox", "updated", conversation.id);
        }
      }
      const email = await client.query<{ id: string }>(
        `INSERT INTO email_outbox (reservation_id, kind, dedupe_key, to_email, payload)
         VALUES ($1, 'contact_message_reply', $2, $3, $4)
         ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
        [
          booking?.id ?? null,
          dedupeKey,
          contact.email,
          JSON.stringify({
            contact_message_id: contact.id,
            guest_name: contact.name,
            subject: contact.subject,
            reply_body: parsed.data.body,
            reference: booking?.reference ?? "",
            account_linked: customerUserId !== null,
            locale: "en",
          }),
        ],
      );
      // Durable thread record so the dashboard shows the exact reply in
      // the conversation history, not only a "replied" badge. Same
      // transaction as the chat message and the email queue row.
      await client.query(
        `INSERT INTO contact_message_replies
           (contact_message_id, sender_user_id, sender_name, body,
            account_linked, email_outbox_id, client_request_id)
         VALUES ($1, $2,
                 COALESCE((SELECT name FROM "user" WHERE id = $2), ''),
                 $3, $4, $5, $6)
         ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL
         DO NOTHING`,
        [
          id,
          identity.userId,
          parsed.data.body,
          customerUserId !== null,
          email.rows[0]?.id ?? null,
          parsed.data.clientRequestId,
        ],
      );
      await client.query(
        `UPDATE contact_messages SET status = 'read', updated_at = now() WHERE id = $1`,
        [id],
      );
      await audit(client, identity.userId, "contact_message.replied", id, {
        accountLinked: customerUserId !== null,
        conversationId,
        reservationReference: booking?.reference ?? null,
        emailOutboxId: email.rows[0]?.id ?? null,
      });
      await client.query("COMMIT");
      return reply.code(201).send({
        ok: true,
        replay: false,
        accountLinked: customerUserId !== null,
        conversationId,
        bookingReference: booking?.reference ?? null,
        emailQueued: true,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { statusCode?: number }).statusCode === 409) {
        return deny(reply, 409, "client_request_id_reused");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/admin/support-chat/conversations", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const query = req.query as { limit?: string; offset?: string; status?: string };
    if (query.status !== undefined && query.status !== "open" && query.status !== "closed") {
      return deny(reply, 400, "invalid_status_filter");
    }
    const { limit, offset } = parsePagination(query, 50);
    const total = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM support_conversations
        WHERE deleted_at IS NULL AND ($1::text IS NULL OR status = $1)`,
      [query.status ?? null],
    );
    const rows = await ctx.pool.query(
      `SELECT c.id, c.status, c.last_message_at, c.last_message_seq::text AS last_message_seq,
              c.created_at, c.updated_at,
              COALESCE(u.email, c.guest_email, '') AS customer_email,
              COALESCE(c.guest_nationality, '') AS customer_nationality,
              COALESCE(CASE WHEN p.full_name ~ '\\S' THEN p.full_name END, CASE WHEN u.name ~ '\\S' THEN u.name END, c.guest_name, '') AS customer_name,
              last.body AS last_message_body,
              last.sender_role AS last_message_sender_role,
              (SELECT count(*)::int FROM support_messages m
                WHERE m.conversation_id = c.id AND m.sender_role = 'customer'
                  AND m.seq > COALESCE(
                    (SELECT last_read_seq FROM support_conversation_reads
                      WHERE conversation_id = c.id AND user_id = $3), 0)) AS unread_count
         FROM support_conversations c
         LEFT JOIN "user" u ON u.id = c.customer_user_id
         LEFT JOIN profiles p ON p.id = c.customer_user_id
         LEFT JOIN support_messages last
           ON last.conversation_id = c.id AND last.seq = c.last_message_seq
        WHERE c.deleted_at IS NULL AND ($1::text IS NULL OR c.status = $1)
        ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC, c.id DESC
        LIMIT $2 OFFSET $4`,
      [query.status ?? null, limit, identity.userId, offset],
    );
    const totalCount = Number(total.rows[0]?.count ?? 0);
    return {
      conversations: rows.rows.map((row) => ({
        id: row.id,
        status: row.status,
        customerEmail: row.customer_email,
        customerNationality: row.customer_nationality,
        customerName: row.customer_name,
        lastMessageAt: row.last_message_at,
        lastMessageSeq: Number(row.last_message_seq),
        lastMessageBody: row.last_message_body ?? "",
        lastMessageSenderRole: row.last_message_sender_role ?? null,
        unreadCount: Number(row.unread_count ?? 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      limit,
      offset,
      total: totalCount,
      hasMore: offset + rows.rows.length < totalCount,
    };
  });

  app.get("/api/admin/support-chat/unread-count", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const result = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM support_messages m
         JOIN support_conversations c ON c.id = m.conversation_id AND c.deleted_at IS NULL
        WHERE m.sender_role = 'customer'
          AND m.seq > COALESCE(
            (SELECT last_read_seq FROM support_conversation_reads
              WHERE conversation_id = m.conversation_id AND user_id = $1), 0)`,
      [identity.userId],
    );
    return { unreadCount: Number(result.rows[0]?.count ?? 0) };
  });

  app.get("/api/admin/support-chat/conversations/:id/messages", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 404, "support_conversation_not_found");
    const query = req.query as { limit?: string; beforeSeq?: string };
    const beforeSeq = parseBeforeSeq(query.beforeSeq);
    if (beforeSeq === null) return deny(reply, 400, "invalid_cursor");
    const { limit } = parsePagination(query, 50);
    const found = await ctx.pool.query(
      `SELECT c.id, c.customer_user_id, c.status, c.last_message_at,
              c.last_message_seq::text AS last_message_seq, c.created_at, c.updated_at,
              COALESCE(u.email, c.guest_email, '') AS customer_email,
              COALESCE(c.guest_nationality, '') AS customer_nationality,
              COALESCE(CASE WHEN p.full_name ~ '\\S' THEN p.full_name END, CASE WHEN u.name ~ '\\S' THEN u.name END, c.guest_name, '') AS customer_name
         FROM support_conversations c
         LEFT JOIN "user" u ON u.id = c.customer_user_id
         LEFT JOIN profiles p ON p.id = c.customer_user_id
        WHERE c.id = $1 AND c.deleted_at IS NULL`,
      [id],
    );
    const conversation = found.rows[0];
    if (!conversation) return deny(reply, 404, "support_conversation_not_found");
    const [page, unread] = await Promise.all([
      listMessages(ctx.pool, id, limit, beforeSeq),
      unreadCount(ctx.pool, id, identity.userId, "customer"),
    ]);
    return {
      conversation: {
        ...publicConversation(conversation as ConversationRow),
        customerEmail: conversation.customer_email,
        customerNationality: conversation.customer_nationality,
        customerName: conversation.customer_name,
      },
      messages: page.messages,
      unreadCount: unread,
      hasMore: page.hasMore,
    };
  });

  app.post("/api/admin/support-chat/conversations/:id/messages", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 404, "support_conversation_not_found");
    const parsed = supportMessageSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_support_message", parsed.error);
    const [userAllowed, ipAllowed] = await Promise.all([
      consumeRateLimit(ctx.pool, `support-chat:staff:${identity.userId}`, 120, 300),
      consumeRateLimit(ctx.pool, `support-chat:staff-ip:${clientIp(req)}`, 120, 300),
    ]);
    if (!userAllowed || !ipAllowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<ConversationRow>(
        `SELECT id, customer_user_id, status, last_message_at,
                last_message_seq::text AS last_message_seq, created_at, updated_at
           FROM support_conversations WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      const conversation = found.rows[0];
      if (!conversation) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "support_conversation_not_found");
      }
      if (conversation.customer_user_id === identity.userId) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "support_self_reply_forbidden");
      }
      const { message, replay } = await insertMessage(
        client,
        conversation,
        identity,
        "staff",
        parsed.data.body,
        parsed.data.clientRequestId,
      );
      if (!replay) {
        if (conversation.customer_user_id) {
          await emitEvent(
            client,
            "customer",
            "support_chat",
            "created",
            conversation.id,
            conversation.customer_user_id,
          );
        }
        await emitEvent(client, "staff", "support_inbox", "updated", conversation.id);
        await audit(client, identity.userId, "support_chat.staff_reply", conversation.id, {
          messageSeq: Number(message.seq),
        });
      }
      await client.query("COMMIT");
      return reply.code(replay ? 200 : 201).send({
        message: publicMessage(message),
        conversationId: conversation.id,
        replay,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { statusCode?: number }).statusCode === 409) {
        return deny(reply, 409, "client_request_id_reused");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/support-chat/conversations/:id/read", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 404, "support_conversation_not_found");
    const parsed = readSchema.safeParse(req.body ?? {});
    if (!parsed.success) return denyValidation(reply, 400, "invalid_read_request", parsed.error);
    const allowed = await consumeRateLimit(
      ctx.pool,
      `support-chat-read:${identity.userId}`,
      240,
      60,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<ConversationRow>(
        `SELECT id, customer_user_id, status, last_message_at,
                last_message_seq::text AS last_message_seq, created_at, updated_at
           FROM support_conversations WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      const conversation = found.rows[0];
      if (!conversation) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "support_conversation_not_found");
      }
      const { lastReadSeq, advanced } = await markRead(
        client,
        conversation,
        identity.userId,
        parsed.data.upToSeq,
      );
      if (advanced) {
        await emitEvent(client, "staff", "support_inbox", "seen", conversation.id);
        if (conversation.customer_user_id) {
          await emitEvent(
            client,
            "customer",
            "support_chat",
            "seen",
            conversation.id,
            conversation.customer_user_id,
          );
        }
      }
      const unread = await unreadCount(client, conversation.id, identity.userId, "customer");
      await client.query("COMMIT");
      return { ok: true, unreadCount: unread, lastReadSeq };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.patch("/api/admin/support-chat/conversations/:id/status", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 404, "support_conversation_not_found");
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_status", parsed.error);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<ConversationRow>(
        `SELECT id, customer_user_id, status, last_message_at,
                last_message_seq::text AS last_message_seq, created_at, updated_at
           FROM support_conversations WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      const conversation = found.rows[0];
      if (!conversation) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "support_conversation_not_found");
      }
      if (conversation.status !== parsed.data.status) {
        await client.query(
          `UPDATE support_conversations SET status = $2, updated_at = now() WHERE id = $1`,
          [id, parsed.data.status],
        );
        await emitEvent(client, "staff", "support_inbox", "updated", id);
        if (conversation.customer_user_id) {
          await emitEvent(
            client,
            "customer",
            "support_chat",
            "updated",
            id,
            conversation.customer_user_id,
          );
        }
        await audit(client, identity.userId, "support_chat.status_changed", id, {
          from: conversation.status,
          to: parsed.data.status,
        });
      }
      await client.query("COMMIT");
      return { ok: true, status: parsed.data.status };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/admin/support-chat/conversations/:id", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return deny(reply, 404, "support_conversation_not_found");
    const allowed = await consumeRateLimit(
      ctx.pool,
      `support-chat-delete:${identity.userId}`,
      30,
      300,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<
        ConversationRow & { message_count: string; guest_token_hash: string | null }
      >(
        `SELECT c.id, c.customer_user_id, c.guest_token_hash, c.status,
                c.last_message_at, c.last_message_seq::text AS last_message_seq,
                c.created_at, c.updated_at,
                (SELECT count(*)::text FROM support_messages m
                  WHERE m.conversation_id = c.id) AS message_count
           FROM support_conversations c
          WHERE c.id = $1 AND c.deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      const conversation = found.rows[0];
      if (!conversation) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "support_conversation_not_found");
      }
      await client.query(
        `UPDATE support_conversations
            SET deleted_at = now(), deleted_by = $2, status = 'closed',
                guest_token_hash = NULL, guest_name = NULL, guest_email = NULL,
                updated_at = now()
          WHERE id = $1`,
        [id, identity.userId],
      );
      await emitEvent(client, "staff", "support_inbox", "updated", id);
      if (conversation.customer_user_id) {
        await emitEvent(
          client,
          "customer",
          "support_chat",
          "updated",
          id,
          conversation.customer_user_id,
        );
      }
      await audit(client, identity.userId, "support_chat.conversation_deleted", id, {
        ownerType: conversation.customer_user_id ? "account" : "guest",
        previousStatus: conversation.status,
        messageCount: Number(conversation.message_count),
        softDelete: true,
      });
      await client.query("COMMIT");
      return { ok: true, deleted: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

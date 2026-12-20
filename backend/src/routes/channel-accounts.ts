import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit, deny, requireAdmin, requireDashboardRead, requireStaff } from "../identity.js";
import type { RouteContext } from "./context.js";

const CHANNELS = [
  "website",
  "phone",
  "walk_in",
  "email",
  "messenger",
  "whatsapp",
  "instagram",
  "booking_com",
  "expedia",
  "other",
] as const;

const settingsSchema = z
  .object({
    commissionPercent: z.number().min(0).max(100).nullable(),
    collectionMethod: z.enum(["property", "platform", "virtual_card", "bank_transfer"]),
    payoutDays: z.number().int().min(0).max(365).nullable(),
    currency: z.enum(["USD", "EGP", "EUR", "GBP"]),
  })
  .strict();

export function registerChannelAccountRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get("/api/admin/channel-accounts", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const [settings, summary, receivables] = await Promise.all([
      ctx.pool.query(
        `SELECT channel, commission_percent::float AS commission_percent,
                collection_method, payout_days, currency
           FROM channel_settings ORDER BY channel`,
      ),
      ctx.pool.query(
        `SELECT r.source_channel AS channel,
                count(*)::int AS bookings,
                COALESCE(sum((r.price->>'totalMinor')::bigint), 0)::bigint AS gross_minor,
                COALESCE(sum(r.commission_minor), 0)::bigint AS commission_minor,
                COALESCE(sum((r.price->>'totalMinor')::bigint - r.commission_minor), 0)::bigint AS net_minor,
                COALESCE(sum(paid.collected_minor), 0)::bigint AS collected_minor
           FROM reservations r
           LEFT JOIN LATERAL (
             SELECT COALESCE(sum(base_amount_minor), 0) AS collected_minor
               FROM payments
              WHERE reservation_id = r.id AND kind = 'payment' AND status = 'succeeded'
           ) paid ON true
          WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed')
          GROUP BY r.source_channel`,
      ),
      ctx.pool.query(
        `SELECT r.id, r.reference, r.guest_name, r.source_channel AS channel,
                r.external_reference, r.check_in, r.check_out, r.status,
                (r.price->>'totalMinor')::bigint AS total_minor, r.commission_minor,
                ((r.price->>'totalMinor')::bigint - r.commission_minor) AS net_minor,
                r.commission_percent::float AS commission_percent,
                r.collection_method, r.payout_due_date, r.payout_received_at,
                COALESCE(paid.collected_minor, 0)::bigint AS collected_minor
           FROM reservations r
           LEFT JOIN LATERAL (
             SELECT COALESCE(sum(base_amount_minor), 0) AS collected_minor
               FROM payments
              WHERE reservation_id = r.id AND kind = 'payment' AND status = 'succeeded'
           ) paid ON true
          WHERE r.source_channel <> 'website'
            AND r.status IN ('pending', 'awaiting_payment', 'confirmed')
          ORDER BY r.check_in DESC
          LIMIT 200`,
      ),
    ]);
    const byChannel = new Map(summary.rows.map((row) => [row.channel, row]));
    return {
      settings: settings.rows,
      summary: CHANNELS.map(
        (channel) =>
          byChannel.get(channel) ?? {
            channel,
            bookings: 0,
            gross_minor: 0,
            commission_minor: 0,
            net_minor: 0,
            collected_minor: 0,
          },
      ),
      receivables: receivables.rows,
    };
  });

  app.patch("/api/admin/channel-settings/:channel", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { channel } = req.params as { channel: string };
    if (!(CHANNELS as readonly string[]).includes(channel)) return deny(reply, 404, "not_found");
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_settings");
    const { commissionPercent, collectionMethod, payoutDays, currency } = parsed.data;
    await ctx.pool.query(
      `INSERT INTO channel_settings (channel, commission_percent, collection_method, payout_days, currency, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (channel) DO UPDATE SET
         commission_percent = EXCLUDED.commission_percent,
         collection_method = EXCLUDED.collection_method,
         payout_days = EXCLUDED.payout_days,
         currency = EXCLUDED.currency,
         updated_at = now()`,
      [channel, commissionPercent, collectionMethod, payoutDays, currency],
    );
    await audit(ctx.pool, identity.userId, "channel_settings.update", channel, parsed.data);
    return { ok: true };
  });

  app.patch("/api/admin/reservations/:id/payout-received", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const body = req.body as { received?: unknown } | null;
    if (typeof body?.received !== "boolean") return deny(reply, 400, "invalid_body");
    const result = await ctx.pool.query(
      `UPDATE reservations
          SET payout_received_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
        WHERE id = $1
        RETURNING id, payout_received_at`,
      [id, body.received],
    );
    if (!result.rows[0]) return deny(reply, 404, "not_found");
    await audit(ctx.pool, identity.userId, "reservation.payout_received", id, {
      received: body.received,
    });
    return result.rows[0];
  });
}

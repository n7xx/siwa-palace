import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { deny, requireDashboardRead, requireStaff } from "../identity.js";
import type { RouteContext } from "./context.js";

const schema = z
  .object({
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    label: z.string().trim().min(1).max(60),
  })
  .strict();

export function registerCalendarColorRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get("/api/admin/calendar-colors", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const rows = await ctx.pool.query(
      `SELECT color, label FROM calendar_color_labels ORDER BY created_at`,
    );
    return { labels: rows.rows };
  });
  app.post("/api/admin/calendar-colors", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_color_label");
    await ctx.pool.query(
      `INSERT INTO calendar_color_labels (color, label) VALUES ($1, $2)
       ON CONFLICT (color) DO UPDATE SET label = EXCLUDED.label`,
      [parsed.data.color.toLowerCase(), parsed.data.label],
    );
    return { ok: true };
  });
}

import type { FastifyInstance } from "fastify";
import { canReadDashboard, clientIp, currentIdentity, deny } from "../identity.js";
import type { RouteContext } from "./context.js";
import { EventHubFullError } from "../events.js";

/**
 * SSE endpoints. The public stream carries only published/visible/active
 * invalidations plus subject-free occupancy changes; the admin stream
 * requires a verified dashboard session, viewer included (admins also receive admin-audience
 * events) and is re-validated on every heartbeat so role/session revocation
 * terminates a live stream. Event payloads never contain row data or PII.
 */
export function registerEventRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get("/api/public/events", async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && origin !== ctx.config.appOrigin) {
      return deny(reply, 403, "untrusted_origin");
    }
    const lastEventId =
      String(req.headers["last-event-id"] ?? "") ||
      String((req.query as { lastEventId?: string }).lastEventId ?? "");
    try {
      await ctx.events.subscribe(req, reply, "public", { lastEventId, clientKey: clientIp(req) });
    } catch (error) {
      if (error instanceof EventHubFullError) return deny(reply, 503, "event_stream_full");
      throw error;
    }
  });

  app.get("/api/admin/events", async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && origin !== ctx.config.appOrigin) {
      return deny(reply, 403, "untrusted_origin");
    }
    const identity = await currentIdentity(ctx.auth, ctx.pool, req);
    if (!identity) return deny(reply, 401, "unauthenticated");
    if (identity.mustChangePassword) return deny(reply, 403, "password_change_required");
    if (!identity.dashboardVerified) return deny(reply, 403, "email_unverified");
    const isAdmin = identity.roles.includes("admin");
    if (!canReadDashboard(identity.roles)) {
      return deny(reply, 403, "dashboard_access_required");
    }
    const lastEventId =
      String(req.headers["last-event-id"] ?? "") ||
      String((req.query as { lastEventId?: string }).lastEventId ?? "");
    try {
      await ctx.events.subscribe(req, reply, isAdmin ? "admin" : "staff", {
        lastEventId,
        clientKey: clientIp(req),
        revalidate: async () => {
          const fresh = await currentIdentity(ctx.auth, ctx.pool, req);
          if (
            !fresh ||
            fresh.userId !== identity.userId ||
            fresh.mustChangePassword ||
            !fresh.dashboardVerified
          )
            return false;
          return isAdmin ? fresh.roles.includes("admin") : canReadDashboard(fresh.roles);
        },
      });
    } catch (error) {
      if (error instanceof EventHubFullError) return deny(reply, 503, "event_stream_full");
      throw error;
    }
  });

  app.get("/api/me/events", async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && origin !== ctx.config.appOrigin) {
      return deny(reply, 403, "untrusted_origin");
    }
    const identity = await currentIdentity(ctx.auth, ctx.pool, req);
    if (!identity) return deny(reply, 401, "unauthenticated");
    if (!identity.emailVerified) return deny(reply, 403, "email_unverified");
    const lastEventId =
      String(req.headers["last-event-id"] ?? "") ||
      String((req.query as { lastEventId?: string }).lastEventId ?? "");
    try {
      await ctx.events.subscribe(req, reply, "customer", {
        lastEventId,
        clientKey: clientIp(req),
        recipientUserId: identity.userId,
        revalidate: async () => {
          const fresh = await currentIdentity(ctx.auth, ctx.pool, req);
          return Boolean(fresh && fresh.userId === identity.userId && fresh.emailVerified);
        },
      });
    } catch (error) {
      if (error instanceof EventHubFullError) return deny(reply, 503, "event_stream_full");
      throw error;
    }
  });
}

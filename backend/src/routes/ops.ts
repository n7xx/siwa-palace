import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { EmailOutboxError, type EmailOutboxDispatcher } from "../email.js";
import { consumeRateLimit, deny, requireAdmin } from "../identity.js";
import type { MaintenanceWorker } from "../maintenance.js";
import { StorageError } from "../storage.js";
import type { RouteContext } from "./context.js";

export interface OpsRouteContext extends RouteContext {
  emailOutbox: EmailOutboxDispatcher;
  /** True when a Turnstile verifier (config or injected) guards public forms. */
  turnstileConfigured: boolean;
  /** Opt-in maintenance scheduler; status is counts/config only, no PII. */
  maintenance: MaintenanceWorker;
}

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const listQuerySchema = z
  .object({
    status: z.enum(["pending", "sending", "sent", "failed", "skipped"]).optional(),
    kind: z
      .string()
      .regex(/^[a-z0-9_-]{1,64}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).max(100_000).optional(),
  })
  .strict();

const flushSchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
    dryRun: z.boolean().optional(),
  })
  .strict();

const sweepSchema = z
  .object({
    // Dry-run unless the caller explicitly opts out AND confirms; deletion
    // additionally needs STORAGE_SWEEP_DELETE_ENABLED=true on the server.
    dryRun: z.boolean().optional().default(true),
    confirm: z.string().max(32).optional(),
    orphanMinAgeHours: z.number().int().min(1).max(8760).optional(),
    tempMinAgeHours: z.number().int().min(1).max(8760).optional(),
    unreferencedRetentionDays: z.number().int().min(1).max(3650).optional(),
    limit: z.number().int().min(1).max(500).optional(),
  })
  .strict();

function opsFailure(reply: FastifyReply, error: unknown) {
  if (error instanceof EmailOutboxError || error instanceof StorageError) {
    return deny(reply, error.status, error.code);
  }
  throw error;
}

/**
 * Admin operations surface: email outbox inspection/retry/flush and the
 * storage retention/orphan sweep. Admin-only (verified session + admin
 * role), origin-guarded by the app boundary, rate limited, and audited on
 * every mutation. No endpoint here can send real email or delete files
 * unless the corresponding provider/master switch is configured.
 */
export function registerOpsRoutes(app: FastifyInstance, ctx: OpsRouteContext): void {
  app.get("/api/admin/ops/status", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    return {
      email: ctx.emailOutbox.status(),
      turnstile: {
        configured: ctx.turnstileConfigured,
        mode: ctx.config.turnstile?.mode ?? "none",
        appEnv: ctx.config.appEnv,
        allowedHostnames: ctx.config.turnstile?.allowedHostnames ?? [],
        allowedActions: ctx.config.turnstile?.allowedActions ?? [],
      },
      storage: {
        sweepDeleteEnabled: ctx.storage.sweepDeleteEnabled,
        orphanMinAgeHours: ctx.config.storageOrphanMinAgeHours ?? 24,
        unreferencedRetentionDays: ctx.config.storageUnreferencedRetentionDays ?? 30,
      },
      maintenance: ctx.maintenance.status(),
    };
  });

  app.get("/api/admin/ops/email-outbox", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = listQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_outbox_query");
    return ctx.emailOutbox.list({
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
      ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
      ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
      ...(parsed.data.offset !== undefined ? { offset: parsed.data.offset } : {}),
    });
  });

  app.post("/api/admin/ops/email-outbox/flush", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = flushSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_flush_request");
    const allowed = await consumeRateLimit(ctx.pool, `ops-flush:${identity.userId}`, 30, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    return ctx.emailOutbox.flush({
      ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
      dryRun: parsed.data.dryRun ?? false,
      actorId: identity.userId,
    });
  });

  app.post("/api/admin/ops/email-outbox/:id/retry", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) return deny(reply, 404, "outbox_row_not_found");
    const allowed = await consumeRateLimit(ctx.pool, `ops-retry:${identity.userId}`, 60, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    try {
      const row = await ctx.emailOutbox.retry(id.toLowerCase(), identity.userId);
      return { row };
    } catch (error) {
      return opsFailure(reply, error);
    }
  });

  app.post("/api/admin/ops/storage/sweep", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = sweepSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_sweep_request");
    if (!parsed.data.dryRun && parsed.data.confirm !== "DELETE") {
      return deny(reply, 400, "sweep_confirmation_required");
    }
    const allowed = await consumeRateLimit(ctx.pool, `ops-sweep:${identity.userId}`, 30, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    try {
      return await ctx.storage.runSweep({
        dryRun: parsed.data.dryRun,
        ...(parsed.data.orphanMinAgeHours !== undefined
          ? { orphanMinAgeHours: parsed.data.orphanMinAgeHours }
          : {}),
        ...(parsed.data.tempMinAgeHours !== undefined
          ? { tempMinAgeHours: parsed.data.tempMinAgeHours }
          : {}),
        ...(parsed.data.unreferencedRetentionDays !== undefined
          ? { unreferencedRetentionDays: parsed.data.unreferencedRetentionDays }
          : {}),
        ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
        actorId: identity.userId,
      });
    } catch (error) {
      return opsFailure(reply, error);
    }
  });
}

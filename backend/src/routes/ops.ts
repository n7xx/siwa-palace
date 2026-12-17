import type { FastifyInstance, FastifyReply } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { EmailOutboxError, renderOutboxEmail, type EmailOutboxDispatcher } from "../email.js";
import { audit, consumeRateLimit, deny, requireAdmin } from "../identity.js";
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

const previewSchema = z
  .object({
    to: z.string().trim().toLowerCase().email().max(254),
    kind: z
      .enum([
        "request_received",
        "confirmed",
        "rejected",
        "cancelled",
        "dates_changed",
        "staff_new_booking",
        "staff_new_message",
        "payment_received",
      ])
      .default("confirmed"),
    locale: z.enum(["en", "ar", "fr", "de", "it", "es", "ru"]).default("ar"),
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

  /**
   * Send one clearly-labelled design preview through the configured
   * provider. Admin-only and rate limited; sample data only, never a real
   * reservation or token. The audit row records recipient domain only.
   */
  app.post("/api/admin/ops/email-preview", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = previewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_email_preview_request");
    if (!ctx.outboxMailer.configured) {
      return deny(reply, 503, "email_provider_not_configured");
    }
    const allowed = await consumeRateLimit(
      ctx.pool,
      `ops-email-preview:${identity.userId}`,
      10,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const rendered = renderOutboxEmail(
      parsed.data.kind,
      {
        reference: "SP-PREVIEW",
        guest_name: "Nashaat",
        guest_email: parsed.data.to,
        name: "Nashaat",
        locale: parsed.data.locale,
        rate_plan_name: "Flexible rate",
        check_in_time: "14:00",
        check_out_time: "12:00",
        nightly_rate_minor: 150000,
        subtotal_minor: 450000,
        tax_minor: 0,
        fees_minor: 0,
        deposit_minor: 90000,
        payment_status: "Deposit paid",
        cancellation_policy:
          "Flexible cancellation according to the rate plan terms shown at booking.",
        contact_email: "no-reply@siwapalace.com",
        hotel_address: "Siwa Palace, Siwa Oasis, Egypt",
        room_name: { en: "Palm Courtyard Room", ar: "غرفة فناء النخيل" },
        check_in: "2027-01-15",
        check_out: "2027-01-18",
        old_check_in: "2027-01-14",
        old_check_out: "2027-01-17",
        nights: 3,
        adults: 2,
        children: 0,
        rooms: 1,
        status: parsed.data.kind,
        total_minor: 450000,
        paid_minor: 90000,
        balance_minor: 360000,
        payment_method: "Card",
        old_total_minor: 420000,
        currency: "EGP",
        source: "website",
        subject: "Preview message",
        message: "This is a sample contact message showing the Siwa Palace email design.",
      },
      { siteUrl: ctx.config.appOrigin },
    );
    if (!rendered) return deny(reply, 400, "invalid_email_preview_request");
    const id = randomUUID();
    try {
      const sent = await ctx.outboxMailer.send({
        id: `email-preview-${id}`,
        kind: "email_preview",
        to: parsed.data.to,
        ...(ctx.config.email?.from ? { from: ctx.config.email.from } : {}),
        subject: `[Preview] ${rendered.subject}`,
        text: `DESIGN PREVIEW — sample data only.\n\n${rendered.text}`,
        html: rendered.html.replace(
          "Transactional email from",
          "Design preview with sample data · Transactional email from",
        ),
      });
      await ctx.pool.query(
        `INSERT INTO email_outbox
           (kind, dedupe_key, to_email, payload, status, attempts, provider_message_id, sent_at)
         VALUES ('email_preview', $1, $2, $3, 'sent', 1, $4, now())
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          `email_preview:${id}`,
          parsed.data.to,
          JSON.stringify({ preview_kind: parsed.data.kind, sample_data: true }),
          sent.providerMessageId,
        ],
      );
      await audit(ctx.pool, identity.userId, "email_preview.sent", id, {
        kind: parsed.data.kind,
        recipientDomain: parsed.data.to.split("@")[1] ?? "",
        providerMessageId: sent.providerMessageId,
      });
      return { ok: true, kind: parsed.data.kind, providerMessageId: sent.providerMessageId };
    } catch (error) {
      const code =
        error instanceof Error && /^[a-z0-9_]+$/.test(error.message)
          ? error.message
          : "email_preview_failed";
      await audit(ctx.pool, identity.userId, "email_preview.failed", id, {
        kind: parsed.data.kind,
        recipientDomain: parsed.data.to.split("@")[1] ?? "",
        errorCode: code,
      }).catch(() => undefined);
      return deny(reply, 502, code);
    }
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

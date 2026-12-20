import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import type { Pool } from "pg";
import {
  createAuth,
  createOutboxIntentMailer,
  createProviderAuthMailer,
  type Auth,
  type Mailer,
} from "./auth.js";
import type { BackendConfig } from "./config.js";
import { attachPoolErrorHandler, createDb, createPool, type Db } from "./db/index.js";
import { randomUUID } from "node:crypto";
import { EventHub } from "./events.js";
import { audit, clientIp, currentIdentity, deny } from "./identity.js";
import { closeLegacySudoSessions } from "./user-trash.js";
import {
  EmailOutboxDispatcher,
  EmailOutboxWorker,
  createOutboxMailer,
  type OutboxMailer,
} from "./email.js";
import { MaintenanceWorker } from "./maintenance.js";
import { STORAGE_CONTENT_TYPES, StorageService } from "./storage.js";
import { createTurnstileVerifier, type TurnstileVerifier } from "./turnstile.js";
import { registerAccountRoutes } from "./routes/account.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerAdminCrudRoutes } from "./routes/admin-crud.js";
import { registerBookingRoutes } from "./routes/booking.js";
import { registerEmailChangeRoutes } from "./routes/email-change.js";
import type { CaptchaVerifier, RouteContext } from "./routes/context.js";
import { registerEventRoutes } from "./routes/events.js";
import { registerOpsRoutes } from "./routes/ops.js";
import { registerPublicRoutes } from "./routes/public.js";
import { registerChannelAccountRoutes } from "./routes/channel-accounts.js";
import { registerCalendarColorRoutes } from "./routes/calendar-colors.js";
import { registerStagingDashboardRoutes } from "./routes/staging-dashboard.js";
import { registerStorageRoutes } from "./routes/storage.js";
import { registerUserTrashRoutes } from "./routes/user-trash.js";
import { registerSupportChatRoutes } from "./routes/support-chat.js";
import { registerTeamCredentialRoutes } from "./routes/team-credentials.js";
import { registerWebhookRoutes } from "./routes/webhooks.js";

export interface BuildAppOptions {
  mailer?: Mailer;
  captchaVerifier?: CaptchaVerifier;
  /** Outbox provider override (tests inject a MockOutboxMailer). */
  outboxMailer?: OutboxMailer;
  /** Turnstile fetch override for tests; production uses global fetch. */
  turnstileFetch?: typeof fetch;
  pool?: Pool;
  logger?: boolean;
  /** SSE heartbeat/revalidation interval; tests shorten it. */
  sseHeartbeatMs?: number;
}

export interface BuiltApp {
  app: FastifyInstance;
  auth: Auth;
  pool: Pool;
  db: Db;
  config: BackendConfig;
  storage: StorageService;
  events: EventHub;
  emailOutbox: EmailOutboxDispatcher;
  emailWorker: EmailOutboxWorker;
  maintenanceWorker: MaintenanceWorker;
  /** Present only when Turnstile env config is complete. */
  turnstile?: TurnstileVerifier;
  close: () => Promise<void>;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * API boundary: the frontend talks only to this backend. Everything not
 * explicitly registered is denied (404), identity comes only from the
 * server session, and mutating requests must carry the trusted Origin
 * (provider callbacks exempted; Better Auth state/PKCE protects those).
 */
export function buildApp(config: BackendConfig, options: BuildAppOptions = {}): BuiltApp {
  const pool =
    options.pool ??
    createPool(config.databaseUrl, {
      ...(config.dbPoolMax ? { max: config.dbPoolMax } : {}),
      ...(config.dbStatementTimeoutMs ? { statementTimeoutMs: config.dbStatementTimeoutMs } : {}),
      ...(config.dbQueryTimeoutMs ? { queryTimeoutMs: config.dbQueryTimeoutMs } : {}),
      ...(config.dbIdleInTransactionTimeoutMs
        ? { idleInTransactionTimeoutMs: config.dbIdleInTransactionTimeoutMs }
        : {}),
      ...(config.dbLockTimeoutMs ? { lockTimeoutMs: config.dbLockTimeoutMs } : {}),
    });
  const db = createDb(pool);
  const outboxMailer = options.outboxMailer ?? createOutboxMailer(config.email);
  const mailer =
    options.mailer ??
    (outboxMailer.configured
      ? createProviderAuthMailer(outboxMailer, config.email?.from, pool)
      : createOutboxIntentMailer(pool));
  const auth = createAuth(config, pool, db, mailer);
  const storage = new StorageService(pool, config);
  // Ops wiring is fail-closed by default. Resend sends only when explicitly
  // configured; Turnstile guards public forms only when its env pair is
  // complete. An injected captchaVerifier (tests) takes precedence.
  const emailOutbox = new EmailOutboxDispatcher(pool, outboxMailer, {
    ...(config.email?.from ? { from: config.email.from } : {}),
    siteUrl: config.appOrigin,
    manageLinkSecret: config.authSecret,
  });
  const turnstile = config.turnstile
    ? createTurnstileVerifier(config.turnstile, {
        pool,
        ...(options.turnstileFetch ? { fetchFn: options.turnstileFetch } : {}),
      })
    : undefined;
  const captchaVerifier =
    options.captchaVerifier ?? (turnstile ? turnstile.asCaptchaVerifier() : undefined);
  const events = new EventHub(pool, {
    ...(options.sseHeartbeatMs ? { heartbeatMs: options.sseHeartbeatMs } : {}),
  });

  const app = Fastify({
    logger:
      options.logger === true
        ? {
            level: config.logLevel ?? "info",
            // Defense in depth: Fastify's default serializers do not log
            // headers, but any future serializer/hook that adds them must
            // still never emit credentials or session cookies.
            redact: {
              paths: [
                "req.headers.authorization",
                "req.headers.cookie",
                "res.headers['set-cookie']",
                "*.password",
                "*.token",
                "*.secret",
              ],
              censor: "[redacted]",
            },
          }
        : false,
    // Socket-peer-first (U09): forwarding headers are never trusted here.
    // A future proxy topology must resolve the client IP explicitly.
    trustProxy: false,
    bodyLimit: 1_048_576,
    // Server-generated request ids only: a client-supplied id is never
    // echoed into logs, so log lines cannot be forged or correlated by
    // an attacker. The id is returned as x-request-id for support.
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    // Bound how long a client may take to deliver a request (slow-loris)
    // without killing long-lived SSE responses: requestTimeout covers
    // request receipt, and no socket inactivity timeout is set because
    // SSE heartbeats are the liveness mechanism there.
    requestTimeout: 30_000,
    keepAliveTimeout: 75_000,
    maxRequestsPerSocket: 1_000,
  });
  attachPoolErrorHandler(pool, (message) => app.log.error(message));

  const emailWorker = new EmailOutboxWorker(emailOutbox, {
    ...(config.email?.workerIntervalMs ? { intervalMs: config.email.workerIntervalMs } : {}),
    ...(config.email?.workerBatchSize ? { batchSize: config.email.workerBatchSize } : {}),
    onSummary: (summary) => {
      if (summary.sent || summary.failed || summary.skipped) {
        app.log.info(
          {
            provider: summary.provider,
            claimed: summary.claimed,
            sent: summary.sent,
            failed: summary.failed,
            skipped: summary.skipped,
            pending: summary.pending,
          },
          "email outbox worker flush",
        );
      }
    },
    onError: (error) => app.log.error({ err: error }, "email outbox worker failed"),
  });

  // Opt-in maintenance scheduler (domain_events pruning + storage sweep).
  // Disabled by default; server.ts starts it only when explicitly enabled.
  const maintenanceWorker = new MaintenanceWorker(pool, storage, config.maintenance, {
    onSummary: (summary) => {
      if (summary.ran || summary.errors.length) {
        app.log.info(
          {
            domainEventsPruned: summary.domainEventsPruned,
            domainEventBatches: summary.domainEventBatches,
            domainEventPruneTruncated: summary.domainEventPruneTruncated,
            storageSweepDryRun: summary.storageSweepDryRun,
            storageOrphanCandidates: summary.storageOrphanCandidates,
            storageTempCandidates: summary.storageTempCandidates,
            storageUnreferencedCandidates: summary.storageUnreferencedCandidates,
            storageDeletedOrphanFiles: summary.storageDeletedOrphanFiles,
            storageDeletedTempFiles: summary.storageDeletedTempFiles,
            storageDeletedUnreferencedObjects: summary.storageDeletedUnreferencedObjects,
            errors: summary.errors,
          },
          "maintenance tick",
        );
      }
    },
    onError: (error) => app.log.error({ err: error }, "maintenance worker failed"),
  });

  // Apple posts callbacks as form_post.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_req, body, done) => {
      try {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      } catch (error) {
        done(error as Error);
      }
    },
  );

  // Storage uploads stream straight to disk; the route enforces admin
  // authorization, size caps, and magic-byte type checks. No other route
  // accepts these media types.
  for (const contentType of STORAGE_CONTENT_TYPES) {
    app.addContentTypeParser(contentType, (_req, payload, done) => done(null, payload));
  }

  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    reply.header("x-request-id", req.id);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("cache-control", "no-store");
    reply.header(
      "content-security-policy",
      "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
    reply.header("x-frame-options", "DENY");
    reply.header(
      "permissions-policy",
      "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
    );
    reply.header("cross-origin-opener-policy", "same-origin");
    reply.header("cross-origin-resource-policy", "same-origin");
    if (config.secureCookies) {
      reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
    }
    // API responses are never indexable, in any environment.
    reply.header("x-robots-tag", "noindex, nofollow, noarchive");
    if (!MUTATING.has(req.method)) return;
    const pathname = new URL(req.url, config.appOrigin).pathname;
    if (pathname.startsWith("/api/auth/callback/")) return;
    // Provider webhook: authenticated by Svix signature over the raw body
    // (routes/webhooks.ts), never by Origin, which Resend does not send.
    if (pathname === "/api/webhooks/resend") return;
    if (req.headers.origin !== config.appOrigin) {
      return deny(reply, 403, "untrusted_origin");
    }
  });

  app.setNotFoundHandler((_req, reply) => deny(reply, 404, "not_found"));
  app.setErrorHandler((error, req, reply) => {
    // Defense in depth: a malformed uuid/boolean reaching a PostgreSQL
    // cast is a client error, never a 500. Routes validate first; this
    // covers any path that still slips through.
    if ((error as { code?: string }).code === "22P02") {
      req.log.warn({ code: "22P02" }, "invalid input syntax");
      return deny(reply, 400, "invalid_input");
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      // Client errors are expected traffic: warn without a stack, and
      // keep stable machine codes without echoing parser internals.
      req.log.warn({ status, code: (error as { code?: string }).code }, "client error");
      const isUpload = new URL(req.url, config.appOrigin).pathname === "/api/admin/storage/objects";
      const code =
        status === 413
          ? isUpload
            ? "file_too_large"
            : "payload_too_large"
          : status === 415
            ? "unsupported_media_type"
            : status === 429
              ? "rate_limited"
              : "bad_request";
      return deny(reply, status, code);
    }
    req.log.error(error);
    return deny(reply, 500, "internal_error");
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  app.get("/readyz", async (_req, reply) => {
    // One round trip, hard 2 s budget: readiness must answer (negatively)
    // even when the database is wedged, or orchestrators cannot act.
    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        pool.query<{ server_version: string; count: string }>(
          `SELECT current_setting('server_version') AS server_version,
                  (SELECT count(*)::text FROM schema_migrations) AS count`,
        ),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("readyz_timeout")), 2_000);
          timer.unref?.();
        }),
      ]);
      const major = Number.parseInt(result.rows[0]?.server_version ?? "0", 10);
      return {
        status: "ready",
        database: "ok",
        postgresMajor: major,
        migrationsApplied: Number(result.rows[0]?.count ?? 0),
        pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
      };
    } catch {
      return deny(reply, 503, "not_ready");
    } finally {
      if (timer) clearTimeout(timer);
    }
  });

  // Only the Better Auth endpoints the product uses may reach the
  // handler (defense in depth behind the web-tier proxy allowlist in
  // src/lib/api/proxy.server.ts; keep both lists identical). Sensitive
  // account actions Better Auth also registers (update-user,
  // change-email, change/set-password, revoke-*, list-sessions,
  // delete-user) stay 404 here: they belong to the custom
  // reauth-gated, audited routes. Apple is skipped, so no Apple
  // callback.
  const AUTH_ROUTES = new Set([
    "POST /api/auth/sign-in/email",
    "POST /api/auth/sign-up/email",
    "POST /api/auth/request-password-reset",
    "POST /api/auth/reset-password",
    "POST /api/auth/send-verification-email",
    "POST /api/auth/sign-in/social",
    "POST /api/auth/link-social",
    "POST /api/auth/unlink-account",
    "POST /api/auth/sign-out",
    "GET /api/auth/list-accounts",
    "GET /api/auth/verify-email",
    "GET /api/auth/callback/google",
    // Apple stays unconfigured/skipped; its form_post callback path is
    // retained so enabling it later needs no proxy change. Better Auth
    // refuses it while no Apple provider is configured.
    "POST /api/auth/callback/apple",
  ]);

  // Better Auth handler behind the same origin boundary. Inbound forwarding
  // headers are stripped and replaced with the socket peer IP so rate
  // limiting cannot be spoofed through headers (U09).
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(req, reply) {
      const pathname = req.url.split("?")[0];
      if (!AUTH_ROUTES.has(`${req.method} ${pathname}`)) {
        return deny(reply, 404, "not_found");
      }
      // Reserved .invalid addresses are internal team identifiers only.
      // Public sign-up must never squat one, and mail-bearing flows must
      // never try to deliver to one.
      if (
        pathname === "/api/auth/sign-up/email" ||
        pathname === "/api/auth/request-password-reset" ||
        pathname === "/api/auth/send-verification-email"
      ) {
        const email =
          req.body && typeof req.body === "object"
            ? String((req.body as { email?: unknown }).email ?? "")
            : "";
        if (email.trim().toLowerCase().endsWith(".invalid")) {
          return pathname === "/api/auth/sign-up/email"
            ? deny(reply, 400, "invalid_email")
            : reply.code(200).send({ status: true });
        }
      }
      // Logout closes any legacy sudo row (0044 retired Sudo Mode;
      // this only covers rows a rolling old-code deploy created)
      // with an audit row before Better Auth deletes the session.
      if (pathname === "/api/auth/sign-out" && req.method === "POST") {
        const identity = await currentIdentity(auth, pool, req).catch(() => null);
        if (identity) {
          await closeLegacySudoSessions(pool, {
            userId: identity.userId,
            sessionId: identity.sessionId,
            reason: "logout",
          }).catch(() => undefined);
        }
      }
      // Credential unlink guard (0044): an admin/staff account must
      // keep its internal password, because email sign-in and every
      // sensitive confirmation share it. Unlinking Google/Apple stays
      // allowed, and guests/viewers keep Better Auth's own rules
      // (allowUnlinkingAll is already false).
      if (pathname === "/api/auth/unlink-account" && req.method === "POST") {
        const providerId =
          req.body && typeof req.body === "object"
            ? String((req.body as { providerId?: unknown }).providerId ?? "")
            : "";
        if (providerId === "credential") {
          const identity = await currentIdentity(auth, pool, req).catch(() => null);
          if (identity && (identity.roles.includes("admin") || identity.roles.includes("staff"))) {
            await audit(pool, identity.userId, "auth.credential_unlink_rejected", identity.userId, {
              roles: identity.roles,
            }).catch(() => undefined);
            return deny(reply, 403, "credential_unlink_forbidden");
          }
        }
      }
      const headers = fromNodeHeaders(req.headers);
      for (const name of [
        "x-forwarded-for",
        "x-forwarded-host",
        "x-forwarded-proto",
        "x-real-ip",
        "forwarded",
        "x-siwa-client-ip",
      ]) {
        headers.delete(name);
      }
      headers.set("x-forwarded-for", clientIp(req));
      const url = new URL(req.url, config.appOrigin);
      let body: string | undefined;
      if (req.method === "GET" || req.body == null) {
        body = undefined;
        headers.delete("content-type");
        headers.delete("content-length");
      } else if (typeof req.body === "string") {
        body = req.body;
      } else if (
        (req.headers["content-type"] ?? "").includes("application/x-www-form-urlencoded")
      ) {
        body = new URLSearchParams(req.body as Record<string, string>).toString();
        headers.set("content-type", "application/x-www-form-urlencoded");
      } else {
        body = JSON.stringify(req.body);
        headers.set("content-type", "application/json");
      }
      headers.delete("content-length");
      const response = await auth.handler(
        new Request(url, {
          method: req.method,
          headers,
          redirect: "manual",
          ...(body === undefined ? {} : { body }),
        }),
      );
      reply.status(response.status);
      const setCookies =
        typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
      });
      if (setCookies.length) reply.header("set-cookie", setCookies);
      return reply.send(await response.text());
    },
  });

  const ctx: RouteContext = {
    config,
    pool,
    db,
    auth,
    storage,
    events,
    outboxMailer,
    authMailer: mailer,
    // An injected mailer (tests) counts as configured; otherwise only
    // a real provider delivers, the intent fallback does not.
    authMailerConfigured: options.mailer !== undefined || outboxMailer.configured,
    ...(captchaVerifier ? { captchaVerifier } : {}),
    captchaTestMode: config.turnstile?.mode === "test",
  };
  registerPublicRoutes(app, ctx);
  registerChannelAccountRoutes(app, ctx);
  registerCalendarColorRoutes(app, ctx);
  registerBookingRoutes(app, ctx);
  registerAccountRoutes(app, ctx);
  registerEmailChangeRoutes(app, ctx);
  registerStagingDashboardRoutes(app, ctx);
  registerAdminRoutes(app, ctx);
  registerAdminCrudRoutes(app, ctx);
  registerStorageRoutes(app, ctx);
  registerSupportChatRoutes(app, ctx);
  registerTeamCredentialRoutes(app, ctx);
  registerUserTrashRoutes(app, ctx);
  registerEventRoutes(app, ctx);
  registerWebhookRoutes(app, { ...ctx, emailOutbox });
  registerOpsRoutes(app, {
    ...ctx,
    emailOutbox,
    turnstileConfigured: Boolean(captchaVerifier),
    maintenance: maintenanceWorker,
  });

  return {
    app,
    auth,
    pool,
    db,
    config,
    storage,
    events,
    emailOutbox,
    emailWorker,
    maintenanceWorker,
    ...(turnstile ? { turnstile } : {}),
    close: async () => {
      await maintenanceWorker.stop();
      await emailWorker.stop();
      await events.close();
      await app.close();
      await pool.end();
    },
  };
}

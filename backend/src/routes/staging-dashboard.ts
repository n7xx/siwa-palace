import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { audit, clientIp, consumeRateLimit, deny, hashToken } from "../identity.js";
import type { RouteContext } from "./context.js";

export const STAGING_DASHBOARD_USER_ID = "staging-dashboard-admin";
export const STAGING_DASHBOARD_EMAIL = "staging-dashboard@example.invalid";
export const STAGING_DASHBOARD_USERNAME = "staging";

const loginSchema = z
  .object({
    username: z.string().trim().min(1).max(64),
    password: z.string().min(1).max(256),
  })
  .strict();

function safeTextEqual(actual: string, expected: string): boolean {
  const a = createHash("sha256").update(actual).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Staging-only dashboard shortcut requested by the owner: the same
 * username/password as the private staging gate signs into a dedicated
 * staging admin identity, alongside Google/email. Production and every
 * non-staging environment return 404, and the route also fails closed
 * when the staging password hash is not configured.
 */
export function registerStagingDashboardRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post("/api/auth/staging-dashboard/sign-in", async (req, reply) => {
    const expectedHash = ctx.config.stagingAccessPasswordSha256;
    if (ctx.config.appEnv !== "staging" || !expectedHash) {
      return deny(reply, 404, "not_found");
    }

    const ip = clientIp(req);
    const allowed = await consumeRateLimit(ctx.pool, `staging-dashboard-login:${ip}`, 10, 15 * 60);
    if (!allowed) {
      await audit(ctx.pool, null, "auth.staging_dashboard_rate_limited", null, {
        environment: "staging",
        ipHash: hashToken(ip),
      });
      return deny(reply, 429, "rate_limited");
    }

    const parsed = loginSchema.safeParse(req.body);
    const usernameOk = parsed.success
      ? safeTextEqual(parsed.data.username, STAGING_DASHBOARD_USERNAME)
      : false;
    const passwordHash = parsed.success
      ? createHash("sha256").update(parsed.data.password).digest("hex")
      : createHash("sha256").update("invalid").digest("hex");
    const passwordOk = safeTextEqual(passwordHash, expectedHash);
    if (!parsed.success || !usernameOk || !passwordOk) {
      await audit(ctx.pool, null, "auth.staging_dashboard_login_failed", null, {
        environment: "staging",
        ipHash: hashToken(ip),
      });
      return deny(reply, 401, "invalid_credentials");
    }

    const credentialHash = await hashPassword(parsed.data.password);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO "user" (id, name, email, email_verified)
         VALUES ($1, 'Staging Dashboard', $2, true)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           email = EXCLUDED.email,
           email_verified = true,
           updated_at = now()`,
        [STAGING_DASHBOARD_USER_ID, STAGING_DASHBOARD_EMAIL],
      );
      await client.query(
        `INSERT INTO profiles (id, email, full_name)
         VALUES ($1, $2, 'Staging Dashboard')
         ON CONFLICT (id) DO UPDATE SET
           email = EXCLUDED.email,
           full_name = EXCLUDED.full_name,
           updated_at = now()`,
        [STAGING_DASHBOARD_USER_ID, STAGING_DASHBOARD_EMAIL],
      );
      await client.query(
        `INSERT INTO account (id, account_id, provider_id, user_id, password)
         VALUES ('staging-dashboard-credential', $1, 'credential', $1, $2)
         ON CONFLICT (user_id, provider_id) DO UPDATE SET
           account_id = EXCLUDED.account_id,
           password = EXCLUDED.password,
           updated_at = now()`,
        [STAGING_DASHBOARD_USER_ID, credentialHash],
      );
      await client.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')
         ON CONFLICT (user_id, role) DO NOTHING`,
        [STAGING_DASHBOARD_USER_ID],
      );
      await audit(
        client,
        STAGING_DASHBOARD_USER_ID,
        "auth.staging_dashboard_login",
        STAGING_DASHBOARD_USER_ID,
        {
          environment: "staging",
          username: STAGING_DASHBOARD_USERNAME,
          ipHash: hashToken(ip),
        },
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    const response = await ctx.auth.api.signInEmail({
      body: {
        email: STAGING_DASHBOARD_EMAIL,
        password: parsed.data.password,
        rememberMe: true,
      },
      headers: new Headers({
        origin: ctx.config.appOrigin,
        "user-agent": String(req.headers["user-agent"] ?? ""),
      }),
      asResponse: true,
    });
    const setCookies =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [response.headers.get("set-cookie")].filter(Boolean);
    for (const cookie of setCookies) reply.header("set-cookie", cookie as string);
    if (!response.ok) {
      // The staging identity can be disabled like any account (#61);
      // this route never clears disabled_at, so the session hook
      // refusal is surfaced instead of a misleading credential error.
      if (response.status === 403) {
        const payload = (await response
          .clone()
          .json()
          .catch(() => null)) as { code?: unknown } | null;
        if (payload?.code === "ACCOUNT_DISABLED") return deny(reply, 403, "account_disabled");
      }
      return deny(reply, 401, "invalid_credentials");
    }
    return {
      ok: true,
      user: {
        id: STAGING_DASHBOARD_USER_ID,
        email: STAGING_DASHBOARD_EMAIL,
        emailVerified: true,
      },
      roles: ["admin"],
    };
  });
}

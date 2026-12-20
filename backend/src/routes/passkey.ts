import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { z } from "zod";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { PRIVILEGED_REAUTH_TTL_SECONDS } from "../auth.js";
import {
  audit,
  consumeRateLimit,
  consumeReauthGrant,
  deny,
  hashToken,
  newToken,
  requireAdmin,
} from "../identity.js";
import {
  PASSKEY_STEPUP_TTL_SECONDS,
  decodePasskeyPublicKey,
  evaluatePasskeyChallenge,
  parsePasskeyTransports,
  passkeyRpConfig,
  validPasskeyStepUpBinding,
} from "../passkey.js";
import type { RouteContext } from "./context.js";

/**
 * Admin passkey step-up (0041).
 *
 * Enrollment, listing and deletion are admin-only and audited here;
 * the registration ceremony itself is the official Better Auth
 * passkey plugin server API (fresh session required by the plugin).
 * The plugin's HTTP endpoints are not allowlisted anywhere, so its
 * sign-in flow is unreachable.
 *
 * Step-up is purpose-bound: start stores a challenge bound to this
 * admin, this session and one action/subject (or sudo_open), and
 * complete verifies the assertion server-side with
 * @simplewebauthn/server, burns the challenge on the first attempt
 * by the bound admin+session, and mints the existing hashed
 * single-use reauth grant (provider_id 'passkey'). Consumers keep
 * using consumeReauthGrant; Google and password reauth are unchanged
 * fallbacks. Audit details never carry credential ids, public keys,
 * challenges or assertion material.
 */

const MAX_PASSKEYS_PER_ADMIN = 10;

const startSchema = z
  .object({
    purpose: z.enum(["admin", "sudo"]),
    action: z
      .enum([
        "delete_user",
        "revoke_role",
        "create_user",
        "reset_password",
        "disable_user",
        "enable_user",
        "change_email",
        "sudo_open",
      ])
      .optional(),
    subjectId: z.string().min(1).max(128).optional(),
  })
  .strict();

const assertionSchema = z
  .object({
    id: z.string().min(1).max(1024),
    rawId: z.string().min(1).max(1024),
    type: z.literal("public-key"),
    response: z
      .object({
        clientDataJSON: z.string().min(1).max(8192),
        authenticatorData: z.string().min(1).max(8192),
        signature: z.string().min(1).max(8192),
        userHandle: z.string().max(1024).nullable().optional(),
      })
      .strict(),
    clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
    authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
  })
  .strict();

const completeSchema = z
  .object({
    challengeId: z.string().uuid(),
    response: assertionSchema,
  })
  .strict();

const registerVerifySchema = z
  .object({
    // The registration response is verified by the Better Auth plugin;
    // only its outer shape is bounded here.
    response: z.record(z.string(), z.unknown()),
    name: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

interface PasskeyRow {
  id: string;
  name: string | null;
  device_type: string;
  backed_up: boolean;
  transports: string | null;
  created_at: Date | null;
  aaguid: string | null;
}

function publicPasskey(row: PasskeyRow) {
  return {
    id: row.id,
    name: row.name,
    deviceType: row.device_type,
    backedUp: row.backed_up,
    transports: parsePasskeyTransports(row.transports),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    aaguid: row.aaguid,
  };
}

/** Forward a Better Auth plugin response, keeping only its cookies. */
async function forwardPluginResponse(reply: FastifyReply, response: Response) {
  const setCookies =
    typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  if (setCookies.length) reply.header("set-cookie", setCookies);
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

function pluginErrorCode(body: unknown): string | undefined {
  if (body && typeof body === "object") {
    const code = (body as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]+$/.test(code)) return code;
  }
  return undefined;
}

/**
 * Sudo Mode integration point: consume the single-use grant a passkey
 * sudo step-up minted. Returns false on replay, expiry, wrong user or
 * a grant minted for any other purpose/action, so the sudo branch can
 * gate opening sudo mode on exactly this check.
 */
export async function consumeSudoStepUpGrant(
  pool: RouteContext["pool"],
  userId: string,
  rawGrant: string,
): Promise<boolean> {
  return consumeReauthGrant(
    pool,
    userId,
    rawGrant,
    "sudo",
    PRIVILEGED_REAUTH_TTL_SECONDS,
    "passkey",
    {
      action: "sudo_open",
      subjectId: null,
    },
  );
}

export function registerPasskeyRoutes(app: FastifyInstance, ctx: RouteContext): void {
  const rp = passkeyRpConfig(ctx.config.appOrigin);

  app.get("/api/me/passkeys", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const rows = await ctx.pool.query<PasskeyRow>(
      `SELECT id, name, device_type, backed_up, transports, created_at, aaguid
         FROM passkey WHERE user_id = $1 ORDER BY created_at NULLS LAST, id`,
      [identity.userId],
    );
    return {
      passkeys: rows.rows.map(publicPasskey),
      stepUpAvailable: rows.rows.length > 0,
      maxPasskeys: MAX_PASSKEYS_PER_ADMIN,
    };
  });

  app.post("/api/me/passkeys/register/options", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const allowed = await consumeRateLimit(
      ctx.pool,
      `passkey-register:${identity.userId}`,
      10,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const count = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM passkey WHERE user_id = $1`,
      [identity.userId],
    );
    if (Number(count.rows[0]?.count ?? 0) >= MAX_PASSKEYS_PER_ADMIN) {
      return deny(reply, 409, "passkey_limit_reached");
    }
    const response = await ctx.auth.api.generatePasskeyRegistrationOptions({
      headers: fromNodeHeaders(req.headers),
      asResponse: true,
    });
    const forwarded = await forwardPluginResponse(reply, response);
    if (forwarded.status >= 400) {
      const code = pluginErrorCode(forwarded.body);
      await audit(ctx.pool, identity.userId, "passkey.register_failed", identity.userId, {
        stage: "options",
        ...(code ? { code } : {}),
      });
      return deny(
        reply,
        forwarded.status === 401 || forwarded.status === 403 ? forwarded.status : 400,
        code === "SESSION_NOT_FRESH" ? "session_not_fresh" : "passkey_registration_failed",
      );
    }
    return reply.code(200).send({ options: forwarded.body });
  });

  app.post("/api/me/passkeys/register/verify", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = registerVerifySchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_passkey_request");
    const allowed = await consumeRateLimit(
      ctx.pool,
      `passkey-register-verify:${identity.userId}`,
      10,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const response = await ctx.auth.api.verifyPasskeyRegistration({
      headers: fromNodeHeaders(req.headers),
      // createSession is never requested: enrollment must not mint a
      // session, it only adds a step-up credential to this admin.
      body: {
        response: parsed.data.response,
        ...(parsed.data.name ? { name: parsed.data.name } : {}),
      },
      asResponse: true,
    });
    const forwarded = await forwardPluginResponse(reply, response);
    if (forwarded.status >= 400) {
      const code = pluginErrorCode(forwarded.body);
      await audit(ctx.pool, identity.userId, "passkey.register_failed", identity.userId, {
        stage: "verify",
        ...(code ? { code } : {}),
      });
      return deny(
        reply,
        forwarded.status === 401 || forwarded.status === 403 ? forwarded.status : 400,
        code === "SESSION_NOT_FRESH" ? "session_not_fresh" : "passkey_registration_failed",
      );
    }
    const created = forwarded.body as {
      id?: unknown;
      name?: unknown;
      deviceType?: unknown;
      backedUp?: unknown;
    } | null;
    const passkeyId = typeof created?.id === "string" ? created.id : null;
    // Re-read our own row so the response never carries the plugin's
    // publicKey/credentialID fields.
    const row = passkeyId
      ? await ctx.pool.query<PasskeyRow>(
          `SELECT id, name, device_type, backed_up, transports, created_at, aaguid
             FROM passkey WHERE id = $1 AND user_id = $2`,
          [passkeyId, identity.userId],
        )
      : null;
    if (!row?.rows[0]) {
      await audit(ctx.pool, identity.userId, "passkey.register_failed", identity.userId, {
        stage: "verify",
        code: "PASSKEY_ROW_MISSING",
      });
      return deny(reply, 500, "passkey_registration_failed");
    }
    await audit(ctx.pool, identity.userId, "passkey.registered", identity.userId, {
      passkeyId: row.rows[0].id,
      deviceType: row.rows[0].device_type,
      backedUp: row.rows[0].backed_up,
    });
    return reply.code(201).send({ passkey: publicPasskey(row.rows[0]) });
  });

  app.delete("/api/me/passkeys/:id", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return deny(reply, 404, "passkey_not_found");
    const allowed = await consumeRateLimit(ctx.pool, `passkey-delete:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    // Own passkeys only; another admin's id is indistinguishable from
    // a missing one.
    const deleted = await ctx.pool.query<{ id: string; name: string | null }>(
      `DELETE FROM passkey WHERE id = $1 AND user_id = $2 RETURNING id, name`,
      [id, identity.userId],
    );
    if (!deleted.rows[0]) return deny(reply, 404, "passkey_not_found");
    await audit(ctx.pool, identity.userId, "passkey.deleted", identity.userId, {
      passkeyId: deleted.rows[0].id,
      ...(deleted.rows[0].name ? { name: deleted.rows[0].name } : {}),
    });
    return { ok: true };
  });

  app.post("/api/reauth/passkey/start", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_passkey_request");
    const binding = validPasskeyStepUpBinding(parsed.data);
    if (!binding) return deny(reply, 403, "invalid_reauth_binding");
    const allowed = await consumeRateLimit(ctx.pool, `passkey-stepup:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const credentials = await ctx.pool.query<{
      credential_id: string;
      transports: string | null;
    }>(
      `SELECT credential_id, transports FROM passkey WHERE user_id = $1 ORDER BY created_at NULLS LAST, id`,
      [identity.userId],
    );
    if (!credentials.rows.length) return deny(reply, 409, "passkey_not_registered");
    const options = await generateAuthenticationOptions({
      rpID: rp.rpID,
      userVerification: "required",
      timeout: PASSKEY_STEPUP_TTL_SECONDS * 1000,
      allowCredentials: credentials.rows.map((row) => ({
        id: row.credential_id,
        transports: parsePasskeyTransports(row.transports) as AuthenticatorTransportFuture[],
      })),
    });
    const inserted = await ctx.pool.query<{ id: string }>(
      `INSERT INTO passkey_stepup_challenges
         (user_id, session_id, purpose, action, subject_id, challenge, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + ($7 || ' seconds')::interval)
       RETURNING id`,
      [
        identity.userId,
        identity.sessionId,
        binding.purpose,
        binding.action,
        binding.subjectId,
        options.challenge,
        String(PASSKEY_STEPUP_TTL_SECONDS),
      ],
    );
    await audit(ctx.pool, identity.userId, "passkey.stepup_started", identity.userId, {
      purpose: binding.purpose,
      action: binding.action,
      subjectId: binding.subjectId,
    });
    return {
      challengeId: inserted.rows[0]?.id,
      options,
      expiresIn: PASSKEY_STEPUP_TTL_SECONDS,
      purpose: binding.purpose,
      action: binding.action,
      subjectId: binding.subjectId,
      providerId: "passkey",
    };
  });

  app.post("/api/reauth/passkey/complete", async (req: FastifyRequest, reply: FastifyReply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = completeSchema.safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_passkey_request");
    const allowed = await consumeRateLimit(
      ctx.pool,
      `passkey-stepup-complete:${identity.userId}`,
      10,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const challenge = await client.query<{
        id: string;
        user_id: string;
        session_id: string;
        purpose: string;
        action: string;
        subject_id: string | null;
        challenge: string;
        expires_at: Date;
        used_at: Date | null;
      }>(
        `SELECT id, user_id, session_id, purpose, action, subject_id,
                challenge, expires_at, used_at
           FROM passkey_stepup_challenges WHERE id = $1 FOR UPDATE`,
        [parsed.data.challengeId],
      );
      const row = challenge.rows[0];
      const fail = async (reason: string) => {
        await audit(client, identity.userId, "passkey.stepup_failed", identity.userId, {
          reason,
          ...(row ? { purpose: row.purpose, action: row.action, subjectId: row.subject_id } : {}),
        });
        await client.query("COMMIT");
        return deny(reply, 403, "passkey_stepup_failed");
      };
      if (!row) return fail("challenge_not_found");
      const evaluation = evaluatePasskeyChallenge(
        {
          userId: row.user_id,
          sessionId: row.session_id,
          purpose: row.purpose,
          action: row.action,
          subjectId: row.subject_id,
          expiresAt: new Date(row.expires_at),
          usedAt: row.used_at ? new Date(row.used_at) : null,
        },
        { userId: identity.userId, sessionId: identity.sessionId },
        new Date(),
      );
      if (!evaluation.ok) return fail(evaluation.reason);
      const binding = evaluation.binding;
      // Burn on the first attempt by the bound admin+session, before
      // verification: a failed or replayed assertion can never be
      // retried against the same challenge.
      await client.query(`UPDATE passkey_stepup_challenges SET used_at = now() WHERE id = $1`, [
        row.id,
      ]);
      // The credential must belong to this admin. An assertion from
      // another user's passkey (cross-user) finds no row here.
      const credential = await client.query<{
        id: string;
        credential_id: string;
        public_key: string;
        counter: number;
        transports: string | null;
      }>(
        `SELECT id, credential_id, public_key, counter, transports
           FROM passkey WHERE credential_id = $1 AND user_id = $2 FOR UPDATE`,
        [parsed.data.response.id, identity.userId],
      );
      const stored = credential.rows[0];
      if (!stored) return fail("credential_not_owned");
      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response: parsed.data.response as AuthenticationResponseJSON,
          expectedChallenge: row.challenge,
          expectedOrigin: rp.origin,
          expectedRPID: rp.rpID,
          requireUserVerification: true,
          credential: {
            id: stored.credential_id,
            publicKey: decodePasskeyPublicKey(stored.public_key),
            counter: stored.counter,
            transports: parsePasskeyTransports(stored.transports) as AuthenticatorTransportFuture[],
          },
        });
      } catch {
        return fail("assertion_invalid");
      }
      if (!verification.verified || !verification.authenticationInfo.userVerified) {
        return fail("assertion_invalid");
      }
      await client.query(
        `UPDATE passkey
            SET counter = $2, device_type = $3, backed_up = $4
          WHERE id = $1`,
        [
          stored.id,
          verification.authenticationInfo.newCounter,
          verification.authenticationInfo.credentialDeviceType,
          verification.authenticationInfo.credentialBackedUp,
        ],
      );
      const token = newToken();
      await client.query(
        `INSERT INTO reauth_grants
           (user_id, token_hash, purpose, provider_id, action, subject_id, expires_at)
         VALUES ($1, $2, $3, 'passkey', $4, $5, now() + ($6 || ' seconds')::interval)`,
        [
          identity.userId,
          hashToken(token),
          binding.purpose,
          binding.action,
          binding.subjectId,
          String(PRIVILEGED_REAUTH_TTL_SECONDS),
        ],
      );
      await audit(client, identity.userId, "passkey.stepup_completed", identity.userId, {
        purpose: binding.purpose,
        action: binding.action,
        subjectId: binding.subjectId,
        passkeyId: stored.id,
      });
      await client.query("COMMIT");
      return {
        grant: token,
        expiresIn: PRIVILEGED_REAUTH_TTL_SECONDS,
        purpose: binding.purpose,
        providerId: "passkey",
        action: binding.action,
        subjectId: binding.subjectId,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

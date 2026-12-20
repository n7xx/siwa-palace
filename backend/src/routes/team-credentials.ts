import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import {
  audit,
  clientIp,
  consumeRateLimit,
  deleteUnusedReauthProofs,
  deny,
  hashToken,
  requireAdmin,
  requireAuth,
} from "../identity.js";
import { authorizeUserManagement, closeLegacySudoSessions } from "../user-trash.js";
import type { RouteContext } from "./context.js";
import { fieldDetail, validationFieldDetails } from "../validation.js";

/**
 * Admin-created team accounts: username+password OR email+password, usable
 * for dashboard sign-in immediately in every environment (production
 * included). This is intentionally separate from invitations and from the
 * staging-only dashboard shortcut, which stays staging-only.
 *
 * Email-verification boundary: provisioning never sets email_verified.
 * An admin asserting an address does not prove mailbox ownership, so the
 * account cannot book as a customer, accept an invitation, claim
 * bootstrap, link Google, or reset-by-email into a verified identity
 * until the mailbox owner verifies through the normal flow. Dashboard
 * access instead requires the team_credentials row created here plus a
 * staff/admin role (see identity.ts dashboardVerified). Username accounts
 * get a reserved .invalid address solely as Better Auth's unique
 * email-shaped identifier; it is never mailed or displayed as contact.
 */
export const TEAM_USERNAME_PATTERN = /^[a-z][a-z0-9._-]{2,31}$/;
export const TEAM_SYNTHETIC_EMAIL_DOMAIN = "team.siwapalace.invalid";

const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "api",
  "auth",
  "bootstrap",
  "dashboard",
  "guest",
  "help",
  "hotel",
  "noreply",
  "no-reply",
  "owner",
  "root",
  "security",
  "siwa",
  "siwapalace",
  "staff",
  "staging",
  "support",
  "system",
  "team",
  "user",
  "users",
]);

const COMMON_PASSWORDS = new Set([
  "123456789012",
  "administrator",
  "changeme1234",
  "letmein12345",
  "password1234",
  "qwerty123456",
  "siwapalace123",
  "welcome12345",
]);

export function normalizeTeamUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function teamSyntheticEmail(username: string): string {
  return `${normalizeTeamUsername(username)}@${TEAM_SYNTHETIC_EMAIL_DOMAIN}`;
}

export function isReservedTeamEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return normalized.endsWith(".invalid");
}

/** Returns a stable field-error code, or null when the password is usable. */
export function teamPasswordIssue(
  password: string,
  identifiers: Array<string | null | undefined>,
): string | null {
  if (password.length < 12) return "password_too_short";
  if (password.length > 128) return "password_too_long";
  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered)) return "password_too_common";
  for (const identifier of identifiers) {
    const value = identifier?.trim().toLowerCase();
    if (!value) continue;
    const local = value.split("@")[0] ?? value;
    if (lowered === value || lowered === local) return "password_matches_identifier";
  }
  return null;
}

const createTeamUserSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    role: z.enum(["viewer", "staff", "admin"]),
    username: z.string().trim().min(3).max(32).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    password: z.string().min(1).max(256),
    mustChangePassword: z.boolean().default(true),
    phone: z.string().trim().max(30).default(""),
    country: z.string().trim().max(80).default(""),
    jobTitle: z.string().trim().max(120).default(""),
    department: z.string().trim().max(120).default(""),
    bio: z.string().trim().max(1000).default(""),
  })
  .strict()
  .refine((value) => Boolean(value.username) !== Boolean(value.email), {
    message: "exactly_one_identifier",
  });

const teamSignInSchema = z
  .object({
    identifier: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(256),
    rememberMe: z.boolean().default(true),
  })
  .strict();

const setPasswordSchema = z
  .object({
    password: z.string().min(1).max(256).optional(),
    newPassword: z.string().min(1).max(256).optional(),
    confirmPassword: z.string().min(1).max(256).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.password) !== Boolean(value.newPassword), {
    message: "exactly_one_password_field",
  });

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(1).max(256),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    password: z.string().min(1).max(256),
    mustChangePassword: z.boolean().default(true),
  })
  .strict();

export function registerTeamCredentialRoutes(app: FastifyInstance, ctx: RouteContext): void {
  /**
   * Create a viewer/staff/admin account directly. Admin-only; every
   * creation spends a fresh bound password grant (0044, no sudo),
   * rate-limited, and atomic: user, Better Auth credential account
   * (scrypt hash via hashPassword), team credential, profile, role and
   * audit commit together or not at all. An existing email is never
   * taken over or re-roled here; invitations remain the path for
   * accounts that already exist.
   */
  app.post("/api/admin/users", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = createTeamUserSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      // Surface the exact field reasons (username length, email format,
      // password bounds) instead of blaming the identifier choice for
      // every schema failure. The exactly-one-identifier refine has no
      // field path, so name the identifier for that one.
      const details = validationFieldDetails(parsed.error).map((detail) =>
        detail.path === "body" ? { path: "identifier", code: "exactly_one_identifier" } : detail,
      );
      const usernameIssue = details.some((detail) => detail.path === "username");
      return deny(reply, 400, usernameIssue ? "invalid_username" : "invalid_team_user", details);
    }
    const data = parsed.data;
    const username = data.username ? normalizeTeamUsername(data.username) : null;
    if (username && RESERVED_USERNAMES.has(username)) {
      return deny(reply, 400, "invalid_username", fieldDetail("username", "reserved_username"));
    }
    if (username && !TEAM_USERNAME_PATTERN.test(username)) {
      const code = /\s/.test(username)
        ? "username_spaces"
        : /^[a-z]/.test(username)
          ? "username_invalid_characters"
          : "username_must_start_with_letter";
      return deny(reply, 400, "invalid_username", fieldDetail("username", code));
    }
    if (data.email && isReservedTeamEmail(data.email)) {
      return deny(reply, 400, "invalid_email", fieldDetail("email", "reserved_email_domain"));
    }
    const passwordIssue = teamPasswordIssue(data.password, [username, data.email, data.name]);
    if (passwordIssue) {
      return deny(reply, 400, passwordIssue, fieldDetail("password", passwordIssue));
    }
    const allowed = await consumeRateLimit(
      ctx.pool,
      `team-user-create:${identity.userId}`,
      20,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      { reauthAction: "create_user", subjectId: null },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");

    const credentialKind = username ? "username" : "email";
    const storedEmail = username ? teamSyntheticEmail(username) : (data.email as string);
    const userId = randomUUID();
    const passwordHash = await hashPassword(data.password);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `team-user:${username ?? storedEmail}`,
      ]);
      // Recheck the actor inside the transaction: role or trust may have
      // been revoked between the route guard and commit.
      const actor = await client.query(
        `SELECT 1 FROM "user" u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'admin'
           LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
            AND (u.email_verified OR tc.user_id IS NOT NULL)
            AND COALESCE(tc.must_change_password, false) = false
          FOR SHARE OF u, r`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      const existing = await client.query<{ id: string; deleted_at: Date | null }>(
        `SELECT id, deleted_at FROM "user" WHERE lower(trim(email)) = lower(trim($1)) LIMIT 1`,
        [storedEmail],
      );
      if (existing.rowCount) {
        const inTrash = Boolean(existing.rows[0]!.deleted_at);
        await client.query("ROLLBACK");
        await audit(ctx.pool, identity.userId, "team_user.create_rejected", null, {
          reason: inTrash ? "identifier_in_trash" : username ? "username_taken" : "user_exists",
          credentialKind,
          role: data.role,
          ...(username ? { username } : { email: storedEmail }),
        });
        // Email/username reuse stays blocked for the whole 30-day
        // trash window; the identifier frees only after purge.
        if (inTrash) {
          return deny(
            reply,
            409,
            "identifier_in_trash",
            fieldDetail(username ? "username" : "email", "identifier_in_trash"),
          );
        }
        return username
          ? deny(reply, 409, "username_taken", fieldDetail("username", "duplicate"))
          : deny(reply, 409, "user_exists", fieldDetail("email", "duplicate"));
      }
      if (username) {
        const taken = await client.query(
          `SELECT 1 FROM team_credentials WHERE username = $1 LIMIT 1`,
          [username],
        );
        if (taken.rowCount) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "username_taken", fieldDetail("username", "duplicate"));
        }
      }
      await client.query(
        `INSERT INTO "user" (id, name, email, email_verified) VALUES ($1, $2, $3, false)`,
        [userId, data.name, storedEmail],
      );
      await client.query(
        `INSERT INTO account (id, account_id, provider_id, user_id, password)
         VALUES ($1, $2, 'credential', $2, $3)`,
        [randomUUID(), userId, passwordHash],
      );
      await client.query(
        `INSERT INTO team_credentials
           (user_id, credential_kind, username, must_change_password, created_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, credentialKind, username, data.mustChangePassword, identity.userId],
      );
      await client.query(
        `INSERT INTO profiles
           (id, email, full_name, phone, country, job_title, department, bio)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          userId,
          username ? "" : storedEmail,
          data.name,
          data.phone,
          data.country,
          data.jobTitle,
          data.department,
          data.bio,
        ],
      );
      await client.query(`INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, $2, $3)`, [
        userId,
        data.role,
        identity.userId,
      ]);
      await audit(client, identity.userId, "team_user.created", userId, {
        role: data.role,
        credentialKind,
        ...(username ? { username } : { email: storedEmail }),
        mustChangePassword: data.mustChangePassword,
        emailVerified: false,
        environment: ctx.config.appEnv,
        authorization: "reauth",
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { code?: string }).code === "23505") {
        return username
          ? deny(reply, 409, "username_taken", fieldDetail("username", "duplicate"))
          : deny(reply, 409, "user_exists", fieldDetail("email", "duplicate"));
      }
      throw error;
    } finally {
      client.release();
    }

    // Email accounts may verify ownership whenever they are ready; the
    // dashboard does not wait for it, and verification is never faked.
    let verificationEmailSent = false;
    if (!username) {
      try {
        await ctx.auth.api.sendVerificationEmail({
          body: {
            email: storedEmail,
            callbackURL: `${ctx.config.appOrigin}/auth/callback?next=${encodeURIComponent("/admin")}`,
          },
          headers: new Headers({
            origin: ctx.config.appOrigin,
            "user-agent": String(req.headers["user-agent"] ?? ""),
          }),
        });
        verificationEmailSent = true;
      } catch {
        verificationEmailSent = false;
      }
    }
    return reply.code(201).send({
      user: {
        id: userId,
        name: data.name,
        email: username ? "" : storedEmail,
        username,
        role: data.role,
        credentialKind,
        emailVerified: false,
        mustChangePassword: data.mustChangePassword,
      },
      verificationEmailSent,
    });
  });

  /**
   * Username/email sign-in for admin-created team accounts. Password
   * verification and session minting stay inside Better Auth; this route
   * only resolves the identifier, rate-limits, audits, and forwards the
   * session cookie on success. Unknown identifiers get the same generic
   * 401 as a wrong password, after a dummy Better Auth attempt so the
   * timing shape stays similar. Customer accounts are not reachable
   * here: only team_credentials rows resolve.
   */
  app.post("/api/auth/team/sign-in", async (req, reply) => {
    const parsed = teamSignInSchema.safeParse(req.body ?? {});
    const ip = clientIp(req);
    const identifier = parsed.success ? parsed.data.identifier.trim().toLowerCase() : "";
    const ipAllowed = await consumeRateLimit(ctx.pool, `team-login-ip:${ip}`, 30, 15 * 60);
    const idAllowed = await consumeRateLimit(
      ctx.pool,
      `team-login-id:${ip}:${hashToken(identifier || "invalid")}`,
      10,
      15 * 60,
    );
    if (!ipAllowed || !idAllowed) {
      await audit(ctx.pool, null, "auth.team_login_rate_limited", null, {
        ipHash: hashToken(ip),
      });
      return deny(reply, 429, "rate_limited");
    }
    if (!parsed.success) return deny(reply, 401, "invalid_credentials");

    const isEmail = identifier.includes("@");
    const found = isEmail
      ? await ctx.pool.query<{
          id: string;
          email: string;
          username: string | null;
          credential_kind: string;
          must_change_password: boolean;
          email_verified: boolean;
        }>(
          `SELECT u.id, u.email, u.email_verified, tc.username, tc.credential_kind, tc.must_change_password
             FROM "user" u JOIN team_credentials tc ON tc.user_id = u.id
            WHERE tc.credential_kind = 'email' AND lower(trim(u.email)) = $1
            LIMIT 1`,
          [identifier],
        )
      : await ctx.pool.query<{
          id: string;
          email: string;
          username: string | null;
          credential_kind: string;
          must_change_password: boolean;
          email_verified: boolean;
        }>(
          `SELECT u.id, u.email, u.email_verified, tc.username, tc.credential_kind, tc.must_change_password
             FROM "user" u JOIN team_credentials tc ON tc.user_id = u.id
            WHERE tc.username = $1
            LIMIT 1`,
          [normalizeTeamUsername(identifier)],
        );
    const target = found.rows[0] ?? null;
    const signInEmail = target?.email ?? (isEmail ? identifier : teamSyntheticEmail(identifier));
    const response = await ctx.auth.api.signInEmail({
      body: {
        email: signInEmail,
        password: parsed.data.password,
        rememberMe: parsed.data.rememberMe,
      },
      headers: new Headers({
        origin: ctx.config.appOrigin,
        "user-agent": String(req.headers["user-agent"] ?? ""),
        "x-forwarded-for": ip,
      }),
      asResponse: true,
    });
    if (!target || !response.ok) {
      // A disabled account (#61) fails inside Better Auth's session
      // hook only after the password proof succeeded, so naming it
      // here is safe and tells the team member what to do next.
      let disabled = false;
      if (target && response.status === 403) {
        const payload = (await response
          .clone()
          .json()
          .catch(() => null)) as { code?: unknown } | null;
        disabled = payload?.code === "ACCOUNT_DISABLED";
      }
      await audit(
        ctx.pool,
        target?.id ?? null,
        disabled ? "auth.team_login_disabled" : "auth.team_login_failed",
        target?.id ?? null,
        {
          identifierKind: isEmail ? "email" : "username",
          identifierHash: hashToken(identifier),
          ipHash: hashToken(ip),
        },
      );
      return disabled
        ? deny(reply, 403, "account_disabled")
        : deny(reply, 401, "invalid_credentials");
    }
    const setCookies =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [response.headers.get("set-cookie")].filter(Boolean);
    for (const cookie of setCookies) reply.header("set-cookie", cookie as string);
    const roles = await ctx.pool.query<{ role: string }>(
      `SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role`,
      [target.id],
    );
    await audit(ctx.pool, target.id, "auth.team_login", target.id, {
      identifierKind: isEmail ? "email" : "username",
      ...(target.username ? { username: target.username } : {}),
      ipHash: hashToken(ip),
    });
    return {
      ok: true,
      user: {
        id: target.id,
        email: target.credential_kind === "username" ? "" : target.email,
        username: target.username,
        credentialKind: target.credential_kind,
        emailVerified: target.email_verified,
        mustChangePassword: target.must_change_password,
      },
      roles: roles.rows.map((row) => row.role),
    };
  });

  /**
   * Set the signed-in admin/staff account's own internal password for
   * the first time (0044). This is how a Google-only admin obtains
   * the password that email sign-in and every sensitive confirmation
   * now share; there is no separate confirmation credential and no
   * team_credentials row is created or touched.
   *
   * Guards, all fail-closed: admin or staff role (never viewer or
   * guest), verified email, a session created within the last five
   * minutes (a fresh Google/email sign-in, so a hijacked old session
   * cannot plant a password), the team password policy
   * (teamPasswordIssue, 12-128), and a rate limit. An account that
   * already has a password gets 409 password_already_set and must use
   * change-password with the current password instead. On success
   * other sessions are revoked, unused reauth proofs are deleted,
   * any legacy sudo row is closed, and auth.password_set is audited
   * without any secret material. The hash is Better Auth scrypt via
   * hashPassword, stored on the credential account row with
   * account_id = user_id, exactly as email sign-in expects.
   */
  app.post("/api/me/set-password", async (req, reply) => {
    const identity = await requireAuth(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    if (!identity.roles.includes("admin") && !identity.roles.includes("staff")) {
      return deny(reply, 403, "staff_required");
    }
    if (identity.mustChangePassword) {
      return deny(reply, 403, "password_change_required");
    }
    if (!identity.emailVerified) {
      return deny(reply, 403, "email_unverified");
    }
    const sessionAgeMs = Date.now() - identity.sessionCreatedAt.getTime();
    if (sessionAgeMs < -60_000 || sessionAgeMs > 5 * 60 * 1000) {
      return deny(reply, 403, "session_not_fresh");
    }
    const parsed = setPasswordSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_password_set");
    const password = (parsed.data.password ?? parsed.data.newPassword) as string;
    if (parsed.data.confirmPassword !== undefined && parsed.data.confirmPassword !== password) {
      return deny(
        reply,
        400,
        "password_confirmation_mismatch",
        fieldDetail("confirmPassword", "password_confirmation_mismatch"),
      );
    }
    const issue = teamPasswordIssue(password, [
      identity.username,
      identity.credentialKind === "username" ? null : identity.email,
    ]);
    if (issue) return deny(reply, 400, issue, fieldDetail("password", issue));
    const allowed = await consumeRateLimit(ctx.pool, `set-password:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const passwordHash = await hashPassword(password);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `set-password:${identity.userId}`,
      ]);
      // Recheck everything inside the transaction: role, mailbox
      // verification, disabled/trash state and session freshness may
      // have changed between the guard and commit.
      const me = await client.query<{
        email_verified: boolean;
        disabled_at: Date | null;
        deleted_at: Date | null;
      }>(
        `SELECT email_verified, disabled_at, deleted_at
           FROM "user" WHERE id = $1 FOR UPDATE`,
        [identity.userId],
      );
      const roleRows = await client.query<{ role: string }>(
        `SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role FOR UPDATE`,
        [identity.userId],
      );
      const row = me.rows[0]
        ? { ...me.rows[0], roles: roleRows.rows.map((r) => r.role) }
        : undefined;
      if (!row || row.disabled_at || row.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 401, "unauthenticated");
      }
      if (!row.roles.includes("admin") && !row.roles.includes("staff")) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "staff_required");
      }
      if (!row.email_verified) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "email_unverified");
      }
      const session = await client.query(
        `SELECT 1 FROM session
          WHERE id = $1 AND user_id = $2
            AND created_at > now() - interval '5 minutes'
            AND created_at < now() + interval '1 minute'`,
        [identity.sessionId, identity.userId],
      );
      if (!session.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "session_not_fresh");
      }
      const credential = await client.query<{ id: string; password: string | null }>(
        `SELECT id, password FROM account
          WHERE user_id = $1 AND provider_id = 'credential'
          FOR UPDATE`,
        [identity.userId],
      );
      if (credential.rows[0]?.password) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "password_already_set");
      }
      if (credential.rowCount) {
        await client.query(
          `UPDATE account
              SET password = $2, account_id = $3, updated_at = now()
            WHERE id = $1`,
          [credential.rows[0]!.id, passwordHash, identity.userId],
        );
      } else {
        await client.query(
          `INSERT INTO account (id, account_id, provider_id, user_id, password)
           VALUES ($1, $2, 'credential', $2, $3)`,
          [randomUUID(), identity.userId, passwordHash],
        );
      }
      await closeLegacySudoSessions(client, {
        userId: identity.userId,
        reason: "password_change",
      });
      await deleteUnusedReauthProofs(client, identity.userId);
      const revoked = await client.query(`DELETE FROM session WHERE user_id = $1 AND id <> $2`, [
        identity.userId,
        identity.sessionId,
      ]);
      await audit(client, identity.userId, "auth.password_set", identity.userId, {
        roles: row.roles,
        revokedOtherSessions: revoked.rowCount ?? 0,
      });
      await client.query("COMMIT");
      return { ok: true, revokedOtherSessions: revoked.rowCount ?? 0 };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { code?: string }).code === "23505") {
        return deny(reply, 409, "password_already_set");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  /**
   * Replace the signed-in account's own password. This is the one
   * sensitive action allowed while must_change_password is set, because
   * it is how the flag clears. Other sessions are revoked; the current
   * session stays so first sign-in can continue into the dashboard.
   */
  app.post("/api/me/change-password", async (req, reply) => {
    const identity = await requireAuth(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = changePasswordSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_password_change");
    const issue = teamPasswordIssue(parsed.data.newPassword, [
      identity.username,
      identity.credentialKind === "username" ? null : identity.email,
    ]);
    if (issue) return deny(reply, 400, issue, fieldDetail("newPassword", issue));
    if (parsed.data.newPassword === parsed.data.currentPassword) {
      return deny(
        reply,
        400,
        "password_unchanged",
        fieldDetail("newPassword", "password_unchanged"),
      );
    }
    const allowed = await consumeRateLimit(ctx.pool, `change-password:${identity.userId}`, 10, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const passwordHash = await hashPassword(parsed.data.newPassword);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      // Lock the credential row before verifying the current password. An
      // admin reset racing this request either commits first (and the
      // verification below fails against the new hash) or waits for this
      // change; it can never be silently overwritten by a change that was
      // authorized with the pre-reset temporary password.
      const credential = await client.query<{ id: string; password: string }>(
        `SELECT id, password FROM account
          WHERE user_id = $1 AND provider_id = 'credential' AND password IS NOT NULL
          FOR UPDATE`,
        [identity.userId],
      );
      if (!credential.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "password_not_set");
      }
      const session = await client.query(`SELECT 1 FROM session WHERE id = $1 AND user_id = $2`, [
        identity.sessionId,
        identity.userId,
      ]);
      if (!session.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 401, "unauthenticated");
      }
      const currentOk = await verifyPassword({
        hash: credential.rows[0]?.password as string,
        password: parsed.data.currentPassword,
      }).catch(() => false);
      if (!currentOk) {
        await client.query("ROLLBACK");
        await audit(ctx.pool, identity.userId, "auth.password_change_failed", identity.userId, {});
        return deny(reply, 403, "current_password_incorrect");
      }
      await client.query(`UPDATE account SET password = $2, updated_at = now() WHERE id = $1`, [
        credential.rows[0]?.id,
        passwordHash,
      ]);
      await client.query(
        `UPDATE team_credentials
            SET must_change_password = false, updated_at = now()
          WHERE user_id = $1`,
        [identity.userId],
      );
      // A password change closes any legacy sudo row and deletes
      // every unused reauth proof, including grants bound to the
      // retained current session: proofs minted under the old
      // password must not authorize anything under the new one.
      await closeLegacySudoSessions(client, {
        userId: identity.userId,
        reason: "password_change",
      });
      await deleteUnusedReauthProofs(client, identity.userId);
      const revoked = await client.query(`DELETE FROM session WHERE user_id = $1 AND id <> $2`, [
        identity.userId,
        identity.sessionId,
      ]);
      await audit(client, identity.userId, "auth.password_changed", identity.userId, {
        revokedOtherSessions: revoked.rowCount ?? 0,
        wasForced: identity.mustChangePassword,
      });
      await client.query("COMMIT");
      return { ok: true, revokedOtherSessions: revoked.rowCount ?? 0 };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  /**
   * Admin reset of a team account's temporary password (the recovery path
   * for username accounts, which have no mailbox). Restricted to
   * admin-created team credentials so an admin can never reset a
   * customer's password and impersonate them. All target sessions die.
   */
  app.post("/api/admin/users/:id/reset-password", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (id === identity.userId) return deny(reply, 409, "cannot_reset_self");
    const parsed = resetPasswordSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_password_reset");
    const target = await ctx.pool.query<{
      email: string;
      username: string | null;
      credential_kind: string;
      deleted_at: Date | null;
      roles: string[];
    }>(
      `SELECT u.email, u.deleted_at, tc.username, tc.credential_kind,
              COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
         FROM "user" u
         JOIN team_credentials tc ON tc.user_id = u.id
         LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.id = $1 GROUP BY u.id, tc.user_id`,
      [id],
    );
    if (!target.rowCount) return deny(reply, 404, "team_user_not_found");
    if (target.rows[0]!.deleted_at) return deny(reply, 409, "user_in_trash");
    const issue = teamPasswordIssue(parsed.data.password, [
      target.rows[0]?.username,
      target.rows[0]?.credential_kind === "username" ? null : target.rows[0]?.email,
    ]);
    if (issue) return deny(reply, 400, issue, fieldDetail("password", issue));
    const allowed = await consumeRateLimit(
      ctx.pool,
      `team-password-reset:${identity.userId}`,
      20,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const authorized = await authorizeUserManagement(
      ctx.pool,
      identity,
      String(req.headers["x-reauth-grant"] ?? ""),
      { reauthAction: "reset_password", subjectId: id },
    );
    if (!authorized) return deny(reply, 403, "admin_reauth_required");
    const passwordHash = await hashPassword(parsed.data.password);
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(
        `SELECT 1 FROM "user" u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'admin'
           LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1
            AND u.disabled_at IS NULL AND u.deleted_at IS NULL
            AND (u.email_verified OR tc.user_id IS NOT NULL)
            AND COALESCE(tc.must_change_password, false) = false
          FOR SHARE OF u, r`,
        [identity.userId],
      );
      if (!actor.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "admin_required");
      }
      await client.query(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, [id]);
      const lockedTarget = await client.query<{ deleted_at: Date | null; roles: string[] }>(
        `SELECT u.deleted_at,
                COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
                  FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
           FROM "user" u
           JOIN team_credentials tc ON tc.user_id = u.id
           LEFT JOIN user_roles r ON r.user_id = u.id
          WHERE u.id = $1 GROUP BY u.id, tc.user_id`,
        [id],
      );
      if (!lockedTarget.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "team_user_not_found");
      }
      if (lockedTarget.rows[0]!.deleted_at) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "user_in_trash");
      }
      const updated = await client.query(
        `UPDATE account SET password = $2, updated_at = now()
          WHERE user_id = $1 AND provider_id = 'credential' RETURNING id`,
        [id, passwordHash],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "password_not_set");
      }
      await client.query(
        `UPDATE team_credentials SET must_change_password = $2, updated_at = now()
          WHERE user_id = $1`,
        [id, parsed.data.mustChangePassword],
      );
      await closeLegacySudoSessions(client, {
        userId: id,
        reason: "password_reset",
        actorId: identity.userId,
      });
      await deleteUnusedReauthProofs(client, id);
      const revoked = await client.query(`DELETE FROM session WHERE user_id = $1`, [id]);
      await audit(client, identity.userId, "team_user.password_reset", id, {
        credentialKind: target.rows[0]?.credential_kind,
        ...(target.rows[0]?.username ? { username: target.rows[0].username } : {}),
        mustChangePassword: parsed.data.mustChangePassword,
        revokedSessions: revoked.rowCount ?? 0,
        authorization: "reauth",
      });
      await client.query("COMMIT");
      return { ok: true, revokedSessions: revoked.rowCount ?? 0 };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

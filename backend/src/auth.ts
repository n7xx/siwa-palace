import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import type { BackendConfig } from "./config.js";
import type { Db } from "./db/index.js";
import type { OutboxMailer } from "./email.js";
import { schema } from "./db/schema.js";

export type AuthMailKind = "verify-email" | "reset-password" | "change-email";
export interface AuthMail {
  kind: AuthMailKind;
  to: string;
  url: string;
}
export type Mailer = (mail: AuthMail) => Promise<void>;

export const SESSION_TTL_SECONDS = 7 * 24 * 3600;
export const ABSOLUTE_SESSION_CAP_SECONDS = 30 * 24 * 3600;
export const REAUTH_TTL_SECONDS = 5 * 60;
export const PRIVILEGED_REAUTH_TTL_SECONDS = 2 * 60;

export const SOCIAL_PROVIDER_IDS = ["google", "apple"] as const;

const AUTH_MAIL_COPY: Record<AuthMailKind, { subject: string; action: string }> = {
  "verify-email": { subject: "Verify your Siwa Palace email", action: "Verify email" },
  "reset-password": { subject: "Reset your Siwa Palace password", action: "Reset password" },
  "change-email": { subject: "Confirm your Siwa Palace email change", action: "Confirm email" },
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Direct auth mail through the configured provider. Token URLs are sent to
 * the recipient only and are never stored in the outbox or logs.
 */
export function createProviderAuthMailer(mailer: OutboxMailer, from?: string, pool?: Pool): Mailer {
  return async (mail) => {
    const copy = AUTH_MAIL_COPY[mail.kind];
    const id = randomUUID();
    try {
      const result = await mailer.send({
        id: `auth-${mail.kind}-${id}`,
        kind: `auth_${mail.kind}`,
        to: mail.to,
        ...(from ? { from } : {}),
        subject: copy.subject,
        text: `${copy.action}: ${mail.url}\n\nIf you did not request this, ignore this email.\n\nSiwa Palace`,
        html: `<p><a href="${escapeHtml(mail.url)}">${copy.action}</a></p><p>If you did not request this, ignore this email.</p><p>Siwa Palace</p>`,
      });
      await pool?.query(
        `INSERT INTO email_outbox (kind,dedupe_key,to_email,payload,status,attempts,provider_message_id,sent_at)
         VALUES ($1,$2,$3,$4,'sent',1,$5,now()) ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          `auth_${mail.kind}`,
          `auth:${mail.kind}:${id}`,
          mail.to,
          JSON.stringify({ note: "direct_provider_token_not_stored" }),
          result.providerMessageId,
        ],
      );
    } catch (error) {
      const code =
        error instanceof Error && /^[a-z0-9_]+$/.test(error.message)
          ? error.message
          : "auth_mail_failed";
      await pool
        ?.query(
          `INSERT INTO email_outbox (kind,dedupe_key,to_email,payload,status,attempts,last_error)
         VALUES ($1,$2,$3,$4,'failed',1,$5) ON CONFLICT (dedupe_key) DO NOTHING`,
          [
            `auth_${mail.kind}`,
            `auth:${mail.kind}:${id}`,
            mail.to,
            JSON.stringify({ note: "direct_provider_token_not_stored" }),
            code,
          ],
        )
        .catch(() => undefined);
      throw error;
    }
  };
}

/**
 * Fallback mailer: records intent only, never the token URL. Used only when
 * no real provider is configured, so non-delivery stays explicit.
 */
export function createOutboxIntentMailer(pool: Pool): Mailer {
  return async (mail) => {
    await pool.query(
      `INSERT INTO email_outbox (kind, dedupe_key, to_email, payload, status)
       VALUES ($1, $2, $3, $4, 'skipped')
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        `auth_${mail.kind}`,
        `auth:${mail.kind}:${mail.to}:${Date.now()}`,
        mail.to,
        JSON.stringify({ note: "mailer_not_configured_token_not_stored" }),
      ],
    );
  };
}

async function consumeLinkGrant(pool: Pool, userId: string, providerId: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE reauth_grants SET used_at = now()
      WHERE id = (
        SELECT id FROM reauth_grants
         WHERE user_id = $1 AND provider_id = $2 AND purpose = 'link'
           AND used_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id`,
    [userId, providerId],
  );
  return result.rowCount === 1;
}

async function linkGrantExists(pool: Pool, userId: string, providerId: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM reauth_grants
      WHERE user_id = $1 AND provider_id = $2 AND purpose = 'link'
        AND used_at IS NULL AND expires_at > now() LIMIT 1`,
    [userId, providerId],
  );
  return result.rowCount === 1;
}

export function createAuth(config: BackendConfig, pool: Pool, db: Db, mailer: Mailer) {
  const socialProviders = {
    ...(config.google
      ? { google: { clientId: config.google.clientId, clientSecret: config.google.clientSecret } }
      : {}),
    ...(config.apple
      ? { apple: { clientId: config.apple.clientId, clientSecret: config.apple.clientSecret } }
      : {}),
  };

  return betterAuth({
    appName: "Siwa Palace",
    baseURL: config.appOrigin,
    basePath: "/api/auth",
    secret: config.authSecret,
    trustedOrigins: [config.appOrigin],
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    emailAndPassword: {
      enabled: true,
      // Guests may start unverified (U03); privileged/sensitive actions and
      // role acceptance require a verified email in the API layer (U07).
      requireEmailVerification: false,
      minPasswordLength: 12,
      resetPasswordTokenExpiresIn: 15 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await mailer({ kind: "reset-password", to: user.email, url });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: 3600,
      sendVerificationEmail: async ({ user, url }) => {
        await mailer({ kind: "verify-email", to: user.email, url });
      },
    },
    user: {
      changeEmail: {
        enabled: true,
        updateEmailWithoutVerification: false,
        sendChangeEmailConfirmation: async ({ user, url }) => {
          await mailer({ kind: "change-email", to: user.email, url });
        },
      },
      // Provider identity gate (U04/U05): verified provider email is required
      // to create or link; linking additionally needs a live explicit grant.
      // Provider role claims are never read.
      validateUserInfo: async ({ user: incoming, source }) => {
        if (source.method !== "oauth") return;
        const providerId = source.oauth?.providerId ?? "";
        if (!(SOCIAL_PROVIDER_IDS as readonly string[]).includes(providerId)) {
          return { error: "unknown_provider" };
        }
        if (incoming.emailVerified !== true) {
          return { error: "provider_email_unverified" };
        }
        if (source.action !== "link-account") return;
        const targetId = String(incoming.id ?? "");
        const target = await pool.query<{ email_verified: boolean }>(
          `SELECT email_verified FROM "user" WHERE id = $1`,
          [targetId],
        );
        if (!target.rows[0]) return { error: "link_target_not_found" };
        if (!target.rows[0].email_verified) return { error: "local_email_unverified" };
        const existing = await pool.query(
          `SELECT 1 FROM account WHERE user_id = $1 AND provider_id = $2`,
          [targetId, providerId],
        );
        if (existing.rowCount) return { error: "provider_already_linked" };
        if (!(await linkGrantExists(pool, targetId, providerId))) {
          return { error: "reauth_grant_required" };
        }
        return;
      },
    },
    account: {
      accountLinking: {
        enabled: true,
        // No trusted providers and no implicit linking, even on a verified
        // matching email. Explicit link only, via reauth grant (U04).
        trustedProviders: [],
        allowDifferentEmails: true,
        disableImplicitLinking: true,
        requireLocalEmailVerified: true,
        allowUnlinkingAll: false,
        updateUserInfoOnLink: false,
      },
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: 24 * 3600,
      freshAge: REAUTH_TTL_SECONDS,
      // Cookie cache stays disabled so revocation/role changes are immediate.
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: config.secureCookies,
      cookiePrefix: "siwa",
      defaultCookieAttributes: {
        httpOnly: true,
        secure: config.secureCookies,
        sameSite: "lax",
        path: "/",
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 30 },
        "/sign-up/email": { window: 60, max: 30 },
        "/request-password-reset": { window: 60, max: 10 },
        "/sign-in/social": { window: 60, max: 30 },
        "/link-social": { window: 60, max: 10 },
      },
    },
    ...(Object.keys(socialProviders).length ? { socialProviders } : {}),
    databaseHooks: {
      account: {
        create: {
          // Second line of defense (U04): a provider account row for a user
          // who already has any login method is a link and must consume a
          // grant atomically. A brand-new provider-only guest has no account
          // rows yet, which is the initial sign-up case.
          before: async (account) => {
            if (account.providerId === "credential") return;
            if (!(SOCIAL_PROVIDER_IDS as readonly string[]).includes(account.providerId))
              return false;
            const existing = await pool.query(`SELECT 1 FROM account WHERE user_id = $1 LIMIT 1`, [
              account.userId,
            ]);
            if (!existing.rowCount) return;
            const consumed = await consumeLinkGrant(pool, account.userId, account.providerId);
            if (!consumed) return false;
            return;
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

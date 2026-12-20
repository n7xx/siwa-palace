import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { passkeyRpConfig } from "./passkey.js";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import type { BackendConfig } from "./config.js";
import type { Db } from "./db/index.js";
import type { OutboxMailer } from "./email.js";
import { renderBrandedEmail } from "./email-design.js";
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

const AUTH_MAIL_COPY: Record<
  AuthMailKind,
  {
    subject: string;
    action: string;
    eyebrow: string;
    title: string;
    intro: string;
    arabic: string;
    arabicTitle: string;
  }
> = {
  "verify-email": {
    subject: "Verify your Siwa Palace email",
    action: "Verify email",
    eyebrow: "Welcome to Siwa Palace",
    title: "Verify your email",
    intro:
      "Welcome to Siwa Palace. Confirm this email address to finish setting up your account and keep your reservations in one place.",
    arabicTitle: "أكد بريدك الإلكتروني",
    arabic:
      "مرحبًا بك في قصر سيوة. أكد عنوان البريد الإلكتروني هذا لإكمال إعداد حسابك وحفظ حجوزاتك في مكان واحد.",
  },
  "reset-password": {
    subject: "Reset your Siwa Palace password",
    action: "Reset password",
    eyebrow: "Account security",
    title: "Reset your password",
    intro:
      "We received a request to reset your Siwa Palace password. Use the secure button below to choose a new one.",
    arabicTitle: "إعادة تعيين كلمة المرور",
    arabic:
      "تلقينا طلبًا لإعادة تعيين كلمة مرور حسابك في قصر سيوة. استخدم الزر الآمن أدناه لاختيار كلمة مرور جديدة.",
  },
  "change-email": {
    subject: "Confirm your Siwa Palace email change",
    action: "Confirm email",
    eyebrow: "Account security",
    title: "Confirm your new email",
    intro:
      "Confirm this address to finish changing the email on your Siwa Palace account. Your account stays unchanged until you confirm.",
    arabicTitle: "تأكيد البريد الإلكتروني الجديد",
    arabic:
      "أكد هذا العنوان لإكمال تغيير البريد الإلكتروني في حسابك بقصر سيوة. لن يتغير حسابك قبل التأكيد.",
  },
};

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
        ...renderBrandedEmail({
          preheader: copy.intro,
          eyebrow: copy.eyebrow,
          title: copy.title,
          paragraphs: [copy.intro],
          arabicParagraph: copy.arabic,
          arabicTitle: copy.arabicTitle,
          nextSteps: [
            "Open the secure button in this email.",
            "Complete the step on the Siwa Palace website.",
            "Ignore this email if you did not request it.",
          ],
          cta: { label: copy.action, url: mail.url },
          note: "This secure link is personal to you. If you did not request this, ignore this email and your account will stay unchanged.",
          siteUrl: new URL(mail.url).origin,
        }),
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
      additionalFields: {
        // Admin-managed disable flag (#61): never accepted from client
        // input and never returned in auth responses.
        disabledAt: {
          type: "date",
          required: false,
          input: false,
          returned: false,
        },
        // Trash flag (0042), same treatment: server-only, never input
        // or returned, read by the session-create hook below.
        deletedAt: {
          type: "date",
          required: false,
          input: false,
          returned: false,
        },
      },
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
    plugins: [
      // Official passkey plugin (0041), used for enrollment only: its
      // HTTP endpoints are absent from the backend and proxy
      // allowlists, and registration is reached through the admin-only
      // audited routes in routes/passkey.ts calling the server API.
      // The plugin's sign-in verification stays unreachable, so a
      // passkey can never mint a session; step-up assertions are
      // purpose-bound in routes/passkey.ts. RP ID/origin come from
      // APP_ORIGIN per environment, attestation is "none" (plugin
      // default), credentials are discoverable-preferred and user
      // verification is required at registration and step-up.
      // Registration additionally requires a fresh session (the
      // plugin's sensitive + fresh session middleware, freshAge
      // above), so a hijacked old session cannot enroll a passkey.
      passkey({
        ...passkeyRpConfig(config.appOrigin),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
        registration: { requireSession: true },
      }),
    ],
    databaseHooks: {
      session: {
        create: {
          // Disabled accounts (#61) can never mint a session, on any
          // sign-in path: email/password, Google/Apple OAuth, the team
          // username route and the staging shortcut all create sessions
          // through Better Auth, so this one hook covers them all. The
          // password/provider proof already succeeded by this point, so
          // naming the disabled state here leaks nothing to strangers.
          // currentIdentity re-checks disabled_at per request as the
          // second line for a session created in a race with disabling.
          before: async (session, context) => {
            // Read through the internal adapter so the check rides the
            // sign-in transaction's own connection. A separate pool
            // query here would need a second connection per concurrent
            // sign-in and exhaust the bounded pool under a login burst
            // (the same pattern Better Auth's admin ban hook uses).
            const internalAdapter = context?.context.internalAdapter;
            let disabledAt: unknown;
            let deletedAt: unknown;
            if (internalAdapter) {
              const target = await internalAdapter.findUserById(session.userId);
              disabledAt = (target as { disabledAt?: unknown } | null)?.disabledAt;
              deletedAt = (target as { deletedAt?: unknown } | null)?.deletedAt;
            } else {
              const target = await pool.query<{
                disabled_at: Date | null;
                deleted_at: Date | null;
              }>(`SELECT disabled_at, deleted_at FROM "user" WHERE id = $1`, [session.userId]);
              disabledAt = target.rows[0]?.disabled_at;
              deletedAt = target.rows[0]?.deleted_at;
            }
            if (disabledAt || deletedAt) {
              throw APIError.from("FORBIDDEN", {
                message: "This account has been disabled. Please contact the hotel.",
                code: "ACCOUNT_DISABLED",
              });
            }
            return;
          },
        },
      },
      account: {
        update: {
          // Better Auth refreshes OAuth tokens on sign-in without
          // setting updatedAt, and the drizzle adapter only stamps it
          // through the schema $onUpdate. Stamp explicitly here too:
          // Google reauth completion proves a fresh Google sign-in by
          // account.updated_at moving past the challenge start, and
          // without this the grant could never be minted in real life.
          before: async () => ({ data: { updatedAt: new Date() } }),
        },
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

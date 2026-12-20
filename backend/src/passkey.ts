/**
 * Passkey step-up configuration and binding rules (migration 0043).
 *
 * Enrollment uses the official Better Auth passkey plugin
 * (@better-auth/passkey, version-matched to better-auth), which stores
 * credentials in the `passkey` table and runs the registration
 * ceremony with attestation "none", discoverable credentials preferred
 * and user verification required (see auth.ts). The plugin's own
 * authentication endpoint is a sign-in: it creates a session and its
 * challenge is bound to neither a purpose nor a target, so it is never
 * exposed. Step-up assertions are verified in routes/passkey.ts with
 * @simplewebauthn/server (the same library the plugin wraps) against
 * a challenge row bound to admin + session + purpose/action/subject,
 * and a verified assertion mints the existing hashed single-use
 * reauth grant. Google and password reauth remain as fallbacks.
 */

export const PASSKEY_RP_NAME = "Siwa Palace";

/** Step-up challenge lifetime: short, single attempt, single use. */
export const PASSKEY_STEPUP_TTL_SECONDS = 2 * 60;

export interface PasskeyRpConfig {
  /** WebAuthn relying party id: the APP_ORIGIN hostname, per environment. */
  rpID: string;
  /** The one accepted ceremony origin: APP_ORIGIN exactly. */
  origin: string;
  rpName: string;
}

/**
 * RP ID and origin derive only from APP_ORIGIN, so staging
 * (staging.siwapalace.com) and production (siwapalace.com) passkeys
 * are separate credentials and a staging assertion can never verify
 * in production. The www host is a different origin and is refused:
 * admins use the canonical APP_ORIGIN host for passkey ceremonies.
 */
export function passkeyRpConfig(appOrigin: string): PasskeyRpConfig {
  const url = new URL(appOrigin);
  const isLocalhost = url.hostname === "localhost" || url.hostname.endsWith(".localhost");
  if (url.protocol !== "https:" && !isLocalhost) {
    throw new Error("Passkey ceremonies require an https APP_ORIGIN (localhost excepted)");
  }
  return { rpID: url.hostname, origin: url.origin, rpName: PASSKEY_RP_NAME };
}

/** Admin operations a passkey step-up grant can be bound to. */
export const PASSKEY_STEPUP_ADMIN_ACTIONS = [
  "delete_user",
  "delete_admin_user",
  "permanent_delete_user",
  "restore_user",
  "open_sudo",
  "revoke_role",
  "create_user",
  "reset_password",
  "disable_user",
  "enable_user",
  "change_email",
] as const;
export type PasskeyStepUpAdminAction = (typeof PASSKEY_STEPUP_ADMIN_ACTIONS)[number];

/**
 * What a step-up proves: one bound admin operation under the single
 * purpose 'admin', exactly like a password or Google confirmation.
 * Opening Sudo Mode is action `open_sudo` with no subject; deleting
 * another admin is `delete_admin_user` bound to that admin, distinct
 * from the non-admin `delete_user`. create_user and open_sudo are the
 * subjectless bindings; every other action must name its target.
 */
export type PasskeyStepUpBinding = {
  purpose: "admin";
  action: PasskeyStepUpAdminAction;
  subjectId: string | null;
};

const SUBJECTLESS_ACTIONS: ReadonlySet<string> = new Set(["create_user", "open_sudo"]);

export function validPasskeyStepUpBinding(input: {
  purpose: string;
  action?: string | undefined;
  subjectId?: string | undefined;
}): PasskeyStepUpBinding | null {
  if (input.purpose !== "admin") return null;
  if (!(PASSKEY_STEPUP_ADMIN_ACTIONS as readonly string[]).includes(input.action ?? "")) {
    return null;
  }
  const action = input.action as PasskeyStepUpAdminAction;
  if (SUBJECTLESS_ACTIONS.has(action)) {
    return input.subjectId === undefined ? { purpose: "admin", action, subjectId: null } : null;
  }
  if (!input.subjectId) return null;
  return { purpose: "admin", action, subjectId: input.subjectId };
}

export interface PasskeyStepUpChallengeRow {
  userId: string;
  sessionId: string;
  purpose: string;
  action: string;
  subjectId: string | null;
  expiresAt: Date;
  usedAt: Date | null;
}

export type PasskeyChallengeRejection =
  "cross_user" | "cross_session" | "already_used" | "expired" | "invalid_binding";

/**
 * Decide whether a stored challenge may be attempted by this caller.
 * Cross-user and cross-session attempts are rejected without burning
 * the challenge, so a stolen challenge id cannot deny the real admin
 * their attempt; the caller burns it only once user and session match
 * and the assertion is about to be verified.
 */
export function evaluatePasskeyChallenge(
  row: PasskeyStepUpChallengeRow,
  caller: { userId: string; sessionId: string },
  now: Date,
): { ok: true; binding: PasskeyStepUpBinding } | { ok: false; reason: PasskeyChallengeRejection } {
  if (row.userId !== caller.userId) return { ok: false, reason: "cross_user" };
  if (row.sessionId !== caller.sessionId) return { ok: false, reason: "cross_session" };
  if (row.usedAt) return { ok: false, reason: "already_used" };
  if (row.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };
  const binding = validPasskeyStepUpBinding({
    purpose: row.purpose,
    action: row.action,
    ...(row.subjectId ? { subjectId: row.subjectId } : {}),
  });
  if (!binding || binding.subjectId !== row.subjectId) {
    return { ok: false, reason: "invalid_binding" };
  }
  return { ok: true, binding };
}

/**
 * Better Auth stores the credential public key as standard base64
 * (@better-auth/utils base64.encode). Decode tolerantly so a future
 * base64url value still verifies instead of silently failing.
 */
export function decodePasskeyPublicKey(stored: string): Uint8Array<ArrayBuffer> {
  const normalized = stored.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(Buffer.from(normalized, "base64"));
}

const KNOWN_TRANSPORTS = new Set(["usb", "nfc", "ble", "smart-card", "hybrid", "internal"]);

/** Stored transports are a comma list; only known values cross to WebAuthn. */
export function parsePasskeyTransports(stored: string | null): string[] {
  if (!stored) return [];
  return stored
    .split(",")
    .map((part) => part.trim())
    .filter((part) => KNOWN_TRANSPORTS.has(part));
}

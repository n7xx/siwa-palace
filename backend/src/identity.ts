import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import type { Pool, PoolClient } from "pg";
import { isIP } from "node:net";
import { ABSOLUTE_SESSION_CAP_SECONDS, type Auth } from "./auth.js";

export type Role = "admin" | "staff" | "viewer";

/** Dashboard read access: any granted team role, viewer included. */
export function canReadDashboard(roles: readonly Role[]): boolean {
  return roles.length > 0;
}

/** Dashboard write access: viewer is read-only by design. */
export function canWriteDashboard(roles: readonly Role[]): boolean {
  return roles.includes("admin") || roles.includes("staff");
}

export function isViewerOnly(roles: readonly Role[]): boolean {
  return roles.includes("viewer") && !canWriteDashboard(roles);
}

export interface Identity {
  userId: string;
  email: string;
  emailVerified: boolean;
  roles: Role[];
  sessionId: string;
  sessionCreatedAt: Date;
  /** Admin-created dashboard credential, if any (0026). */
  username: string | null;
  credentialKind: "username" | "email" | null;
  mustChangePassword: boolean;
  /**
   * Dashboard trust: a verified mailbox OR an admin-created team
   * credential. This never claims mailbox ownership by itself;
   * emailVerified remains the only mailbox-ownership signal and still
   * gates customer booking, invitations, bootstrap and account linking.
   */
  dashboardVerified: boolean;
}

/**
 * Real client IP for rate limits. The backend is reachable only from the
 * web tier on the private app network; the web proxy strips every
 * client-supplied forwarding header and sets x-siwa-client-ip itself from
 * the last Traefik hop (src/lib/api/proxy.server.ts). The header is honored
 * only when TRUST_CLIENT_IP_HEADER=true (set in compose, where that
 * topology holds); otherwise the socket peer is used, so a directly
 * exposed backend cannot be spoofed through headers.
 */
export function clientIp(req: FastifyRequest): string {
  if (process.env.TRUST_CLIENT_IP_HEADER === "true") {
    const raw = req.headers["x-siwa-client-ip"];
    const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (value && isIP(value)) return value;
  }
  return req.ip;
}

export const hashToken = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

export const newToken = (): string => randomBytes(32).toString("base64url");

export function safeHashEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function audit(
  db: Pool | PoolClient,
  actorId: string | null,
  action: string,
  subjectId: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    `INSERT INTO audit_events (actor_id, action, subject_id, detail) VALUES ($1, $2, $3, $4)`,
    [actorId, action, subjectId, JSON.stringify(detail)],
  );
}

/**
 * Fixed-window limiter over the shared PostgreSQL store (U09 direction).
 * Keys are hashed before storage; store errors propagate so callers fail
 * closed instead of silently allowing the request.
 */
export async function consumeRateLimit(
  pool: Pool,
  rawKey: string,
  limit: number,
  windowSeconds = 60,
): Promise<boolean> {
  const key = hashToken(rawKey);
  const result = await pool.query<{ count: number }>(
    `INSERT INTO rate_limits (bucket_key, count, window_started_at)
     VALUES ($1, 1, now())
     ON CONFLICT (bucket_key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_started_at < now() - ($2 || ' seconds')::interval
                    THEN 1 ELSE rate_limits.count + 1 END,
       window_started_at = CASE WHEN rate_limits.window_started_at < now() - ($2 || ' seconds')::interval
                    THEN now() ELSE rate_limits.window_started_at END
     RETURNING count`,
    [key, String(windowSeconds)],
  );
  return (result.rows[0]?.count ?? limit + 1) <= limit;
}

/**
 * Trusted identity comes only from the Better Auth server session plus a
 * fresh user_roles read on every request (U07). Identity/role headers from
 * the client or provider claims are never consulted. Sessions older than the
 * absolute cap are deleted and denied (U03).
 */
export async function currentIdentity(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
): Promise<Identity | null> {
  const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!result) return null;
  const createdMs = new Date(result.session.createdAt).getTime();
  const capMs = createdMs + ABSOLUTE_SESSION_CAP_SECONDS * 1000;
  if (Date.now() >= capMs) {
    await pool.query(`DELETE FROM session WHERE id = $1`, [result.session.id]);
    return null;
  }
  if (new Date(result.session.expiresAt).getTime() > capMs) {
    await pool.query(`UPDATE session SET expires_at = $2 WHERE id = $1`, [
      result.session.id,
      new Date(capMs),
    ]);
  }
  const [accountState, roles, credential] = await Promise.all([
    pool.query<{ disabled_at: Date | null; deleted_at: Date | null }>(
      `SELECT disabled_at, deleted_at FROM "user" WHERE id = $1`,
      [result.user.id],
    ),
    pool.query<{ role: Role }>(`SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role`, [
      result.user.id,
    ]),
    pool.query<{
      username: string | null;
      credential_kind: "username" | "email";
      must_change_password: boolean;
    }>(
      `SELECT username, credential_kind, must_change_password
         FROM team_credentials WHERE user_id = $1`,
      [result.user.id],
    ),
  ]);
  // Disabled (#61) and trashed (0042) accounts hold no identity even
  // if a session row survived: disabling/trashing deletes sessions in
  // its transaction, and this per-request re-check closes the race
  // where a sign-in minted a session just before that committed. All
  // of the account's sessions are deleted so the cookie is dead
  // everywhere, not only on this request.
  if (
    !accountState.rows[0] ||
    accountState.rows[0].disabled_at ||
    accountState.rows[0].deleted_at
  ) {
    await pool.query(`DELETE FROM session WHERE user_id = $1`, [result.user.id]);
    return null;
  }
  const teamCredential = credential.rows[0] ?? null;
  return {
    userId: result.user.id,
    email: result.user.email,
    emailVerified: result.user.emailVerified,
    roles: roles.rows.map((r) => r.role),
    sessionId: result.session.id,
    sessionCreatedAt: new Date(result.session.createdAt),
    username: teamCredential?.username ?? null,
    credentialKind: teamCredential?.credential_kind ?? null,
    mustChangePassword: teamCredential?.must_change_password === true,
    dashboardVerified: result.user.emailVerified || teamCredential !== null,
  };
}

/**
 * Send a denial and return the reply. Route handlers must `return deny(...)`:
 * returning null/undefined after send makes Fastify try to send a second
 * payload (FST_ERR_REP_ALREADY_SENT). Guards below send the denial and
 * return null to their caller instead.
 */
export interface FieldDetail {
  path: string;
  code: string;
}

export function deny(
  reply: FastifyReply,
  status: number,
  error: string,
  fields?: FieldDetail[],
): FastifyReply {
  return reply.code(status).send(fields?.length ? { error, fields } : { error });
}

/** Default-deny guards: each returns the identity or sends the denial. */
export async function requireAuth(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  const identity = await currentIdentity(auth, pool, req);
  if (!identity) {
    deny(reply, 401, "unauthenticated");
    return null;
  }
  return identity;
}

export async function requireVerified(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  const identity = await requireAuth(auth, pool, req, reply);
  if (!identity) return null;
  if (!identity.emailVerified) {
    deny(reply, 403, "email_unverified");
    return null;
  }
  return identity;
}

/**
 * Sensitive account actions (password reauth, revoke-all-sessions) accept
 * the same trust as the dashboard: verified mailbox or admin-created team
 * credential. A temporary admin-issued password must be replaced first.
 */
export async function requireAccountVerified(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  const identity = await requireAuth(auth, pool, req, reply);
  if (!identity) return null;
  if (identity.mustChangePassword) {
    deny(reply, 403, "password_change_required");
    return null;
  }
  if (!identity.dashboardVerified) {
    deny(reply, 403, "email_unverified");
    return null;
  }
  return identity;
}

async function requireDashboardRole(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
  allowed: (identity: Identity) => boolean,
  denial: (identity: Identity) => string,
): Promise<Identity | null> {
  const identity = await requireAuth(auth, pool, req, reply);
  if (!identity) return null;
  if (!allowed(identity)) {
    deny(reply, 403, denial(identity));
    return null;
  }
  if (identity.mustChangePassword) {
    deny(reply, 403, "password_change_required");
    return null;
  }
  if (!identity.dashboardVerified) {
    deny(reply, 403, "email_unverified");
    return null;
  }
  return identity;
}

/**
 * Read guard for operational dashboard data. Viewer, staff and admin may
 * read; an account with no team role gets a specific denial instead of a
 * generic forbidden.
 */
export async function requireDashboardRead(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  return requireDashboardRole(
    auth,
    pool,
    req,
    reply,
    (identity) => canReadDashboard(identity.roles),
    () => "dashboard_access_required",
  );
}

/**
 * Write guard for operational dashboard data. A viewer-only account is
 * refused with viewer_read_only so the UI can explain the exact cause;
 * an account with no team role is refused with staff_required.
 */
export async function requireStaff(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  return requireDashboardRole(
    auth,
    pool,
    req,
    reply,
    (identity) => canWriteDashboard(identity.roles),
    (identity) => (isViewerOnly(identity.roles) ? "viewer_read_only" : "staff_required"),
  );
}

export async function requireAdmin(
  auth: Auth,
  pool: Pool,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  return requireDashboardRole(
    auth,
    pool,
    req,
    reply,
    (identity) => identity.roles.includes("admin"),
    () => "admin_required",
  );
}

/**
 * Operations a reauth grant can be bound to (0034; change_email in
 * 0036). change_email is the one bound action a non-admin may mint,
 * with purpose 'sensitive' and only for their own account; an admin
 * mints it with purpose 'admin' for any team account.
 */
export type ReauthAction =
  | "delete_user"
  | "delete_admin_user"
  | "permanent_delete_user"
  | "restore_user"
  | "revoke_role"
  | "create_user"
  | "reset_password"
  | "disable_user"
  | "enable_user"
  | "change_email"
  | "revoke_sessions";

export interface ReauthBinding {
  action: ReauthAction;
  /**
   * Target user id; null only for create_user, which has no target yet
   * (it also covers creating/resending an admin invitation).
   */
  subjectId?: string | null;
}

/**
 * Atomically consume a hashed single-use reauth grant bound to user,
 * purpose, the exact session that minted it, and max age. Returns
 * false on any mismatch.
 *
 * Password-only (0044): grants spent here must be provider-free.
 * Google/passkey-minted grants no longer exist, and a legacy row with
 * a provider_id can never authorize a sensitive/admin operation; the
 * only provider-bound grants are purpose 'link', consumed separately
 * by the account-linking hook in auth.ts. Session binding means a
 * grant minted in one session cannot be spent from another session of
 * the same admin, and legacy grants without a session are refused.
 *
 * Operation binding: when `binding` is given the grant must carry
 * exactly that action and subject, so a confirmation for deleting one
 * user cannot be spent on another user or another admin action. When
 * it is omitted only generic (unbound) grants are accepted, so a bound
 * grant cannot leak into an unrelated endpoint either.
 */
export async function consumeReauthGrant(
  pool: Pool | PoolClient,
  userId: string,
  rawToken: string,
  purpose: string,
  maxAgeSeconds: number,
  sessionId: string,
  binding?: ReauthBinding,
): Promise<boolean> {
  if (!rawToken || !sessionId) return false;
  const result = await pool.query(
    `UPDATE reauth_grants SET used_at = now()
      WHERE token_hash = $1 AND user_id = $2 AND purpose = $3
        AND provider_id IS NULL
        AND session_id = $4
        AND used_at IS NULL AND expires_at > now()
        AND created_at > now() - ($5 || ' seconds')::interval
        AND action IS NOT DISTINCT FROM $6::text
        AND subject_id IS NOT DISTINCT FROM $7::text
      RETURNING id`,
    [
      hashToken(rawToken),
      userId,
      purpose,
      sessionId,
      String(maxAgeSeconds),
      binding?.action ?? null,
      binding?.subjectId ?? null,
    ],
  );
  return result.rowCount === 1;
}

/**
 * Delete every unused reauth proof for a user: password grants plus
 * the dormant Google/passkey challenge rows (0044 retired both
 * flows; the tables stay for rollback, the rows must not survive a
 * password set/change, disable, trash or session revocation).
 * Callers run this inside their transaction.
 */
export async function deleteUnusedReauthProofs(
  db: Pool | PoolClient,
  userId: string,
): Promise<void> {
  await db.query(`DELETE FROM reauth_grants WHERE user_id = $1 AND used_at IS NULL`, [userId]);
  await db.query(`DELETE FROM google_reauth_challenges WHERE user_id = $1 AND used_at IS NULL`, [
    userId,
  ]);
  await db.query(`DELETE FROM passkey_stepup_challenges WHERE user_id = $1 AND used_at IS NULL`, [
    userId,
  ]);
}

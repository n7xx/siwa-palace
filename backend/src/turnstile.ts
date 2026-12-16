import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { TurnstileConfig } from "./config.js";
import { hashToken } from "./identity.js";

/**
 * Cloudflare Turnstile verification, fail-closed at every step: no config
 * means no verifier is constructed (public routes answer 503), and any
 * network error, non-200, malformed body, hostname/action mismatch, stale
 * challenge, or previously consumed token is a rejection. The secret is
 * only ever sent to Cloudflare's siteverify endpoint, never logged.
 */

export const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Turnstile tokens are valid for 300 s; allow a small clock-skew margin. */
export const TURNSTILE_MAX_CHALLENGE_AGE_MS = 5 * 60_000;
export const TURNSTILE_DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
const TURNSTILE_CLOCK_SKEW_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 8_000;

export type TurnstileFailure =
  | "missing_token"
  | "token_too_long"
  | "reused"
  | "unavailable"
  | "invalid"
  | "expired_or_duplicate"
  | "hostname_mismatch"
  | "action_mismatch"
  | "stale_challenge";

export type TurnstileResult =
  { ok: true; hostname: string; action: string } | { ok: false; reason: TurnstileFailure };

export interface TurnstileVerifyOptions {
  /** When set, the widget action must match exactly. */
  expectedAction?: string;
  remoteIp?: string;
}

export interface TurnstileVerifier {
  readonly configured: true;
  verify(token: string, options?: TurnstileVerifyOptions): Promise<TurnstileResult>;
  /**
   * Adapter for the existing route captcha contract
   * (`(token, ip) => Promise<boolean>` in routes/context.ts). The routes do
   * not name their widget action, so the adapter accepts any action in the
   * configured allowlist (booking/contact by default) and nothing else.
   */
  asCaptchaVerifier(): (token: string, remoteIp: string) => Promise<boolean>;
}

export interface TurnstileDeps {
  fetchFn?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  /**
   * Replay pre-check store. Booking routes insert the token hash into
   * used_captcha_tokens after a successful verify, so the verifier only
   * reads here: inserting would make the booking route's own single-use
   * insert conflict and reject a valid first use. Contact submissions rely
   * on Cloudflare's own duplicate detection (a consumed token answers
   * timeout-or-duplicate) plus this pre-check for booking-consumed tokens.
   */
  pool?: Pool;
}

interface SiteverifyBody {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  challenge_ts?: unknown;
  "error-codes"?: unknown;
}

export function createTurnstileVerifier(
  config: TurnstileConfig,
  deps: TurnstileDeps = {},
): TurnstileVerifier {
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const allowedHostnames = new Set(config.allowedHostnames.map((h) => h.toLowerCase()));
  const allowedActions = new Set(config.allowedActions.map((a) => a.toLowerCase()));

  async function verify(
    token: string,
    options: TurnstileVerifyOptions = {},
  ): Promise<TurnstileResult> {
    if (!token) return { ok: false, reason: "missing_token" };
    if (token.length > 4096) return { ok: false, reason: "token_too_long" };

    if (config.mode === "test" && token !== TURNSTILE_DUMMY_TOKEN) {
      return { ok: false, reason: "invalid" };
    }
    if (deps.pool && config.mode !== "test") {
      try {
        const used = await deps.pool.query(
          `SELECT 1 FROM used_captcha_tokens WHERE token_hash = $1`,
          [hashToken(token)],
        );
        if (used.rowCount) return { ok: false, reason: "reused" };
      } catch {
        // Replay store unreachable: fail closed rather than skip the check.
        return { ok: false, reason: "unavailable" };
      }
    }

    let body: SiteverifyBody | null;
    try {
      const form = new URLSearchParams({
        secret: config.secretKey,
        response: token,
        // Fresh idempotency key per attempt: a deterministic key would let
        // Cloudflare replay a cached success for a reused token.
        idempotency_key: randomUUID(),
      });
      if (options.remoteIp) form.set("remoteip", options.remoteIp);
      const res = await fetchFn(TURNSTILE_SITEVERIFY_URL, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return { ok: false, reason: "unavailable" };
      body = (await res.json().catch(() => null)) as SiteverifyBody | null;
    } catch {
      return { ok: false, reason: "unavailable" };
    }

    if (!body || body.success !== true) {
      const codes = Array.isArray(body?.["error-codes"])
        ? body["error-codes"].filter((c): c is string => typeof c === "string")
        : [];
      if (codes.includes("timeout-or-duplicate")) {
        return { ok: false, reason: "expired_or_duplicate" };
      }
      if (codes.some((c) => c.startsWith("internal"))) {
        return { ok: false, reason: "unavailable" };
      }
      return { ok: false, reason: "invalid" };
    }

    const hostname = typeof body.hostname === "string" ? body.hostname.toLowerCase() : "";
    const action = typeof body.action === "string" ? body.action : "";
    if (config.mode === "test") {
      // Cloudflare's dummy siteverify response is documented with hostname
      // example.com and no widget action. Accept only that exact shape, and
      // only after a real siteverify success for the fixed dummy token.
      if (hostname !== "example.com") return { ok: false, reason: "hostname_mismatch" };
      if (action && !allowedActions.has(action.toLowerCase())) {
        return { ok: false, reason: "action_mismatch" };
      }
      return { ok: true, hostname, action };
    }
    if (!hostname || !allowedHostnames.has(hostname)) {
      return { ok: false, reason: "hostname_mismatch" };
    }
    if (options.expectedAction !== undefined) {
      if (action !== options.expectedAction) return { ok: false, reason: "action_mismatch" };
    } else if (!allowedActions.has(action.toLowerCase())) {
      return { ok: false, reason: "action_mismatch" };
    }
    const challengeTs = typeof body.challenge_ts === "string" ? Date.parse(body.challenge_ts) : NaN;
    if (!Number.isFinite(challengeTs)) return { ok: false, reason: "stale_challenge" };
    const ageMs = now() - challengeTs;
    if (ageMs > TURNSTILE_MAX_CHALLENGE_AGE_MS || ageMs < -TURNSTILE_CLOCK_SKEW_MS) {
      return { ok: false, reason: "stale_challenge" };
    }
    return { ok: true, hostname, action };
  }

  return {
    configured: true,
    verify,
    asCaptchaVerifier: () => async (token, remoteIp) => (await verify(token, { remoteIp })).ok,
  };
}

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed direct manage links for reservation emails, plus the phone
 * last-4 comparison used by the alternative guest lookup.
 *
 * The token is an HMAC over (reference, expiry) keyed by the server auth
 * secret; nothing is stored, so there is no token table to leak and a
 * database read alone cannot mint links. Expiry is checkout + 30 days:
 * long enough to manage the stay and review the receipt afterwards,
 * short enough that a forwarded email does not stay a live key forever.
 * Possession of the link is equivalent to possession of the email it was
 * sent to, which already carried the reference and guest email.
 */

export const MANAGE_LINK_GRACE_DAYS = 30;

const DAY_MS = 86_400_000;

function signature(secret: string, reference: string, expiresAt: number): Buffer {
  return createHmac("sha256", secret).update(`manage:v1:${reference}:${expiresAt}`).digest();
}

/** Expiry (epoch seconds) for a stay checking out on `checkOut` (ISO date). */
export function manageLinkExpiry(checkOut: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return null;
  const checkoutMs = Date.parse(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(checkoutMs)) return null;
  return Math.floor((checkoutMs + MANAGE_LINK_GRACE_DAYS * DAY_MS) / 1000);
}

/** Mint the `t` query value for /manage, or null when checkout is unusable. */
export function signManageToken(
  secret: string,
  reference: string,
  checkOut: string,
): string | null {
  const expiresAt = manageLinkExpiry(checkOut);
  if (expiresAt === null || !secret || !reference) return null;
  return `${expiresAt}.${signature(secret, reference, expiresAt).toString("base64url")}`;
}

/** Constant-time verification; malformed, forged, or expired tokens fail. */
export function verifyManageToken(
  secret: string,
  reference: string,
  token: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !reference || typeof token !== "string") return false;
  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < nowSeconds) return false;
  // A signed expiry far beyond any stay means the token was not minted by
  // signManageToken for a real checkout; cap the accepted horizon.
  if (expiresAt > nowSeconds + 400 * 86_400) return false;
  const expected = signature(secret, reference, expiresAt);
  const presented = Buffer.from(match[2] as string, "base64url");
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

const digitsOnly = (value: string): string => value.replace(/\D/g, "");

/**
 * Last-4 phone proof. The stored number must carry at least 7 digits so
 * the last 4 are never (nearly) the whole number, and the comparison is
 * over digits only so formatting, spaces, and country-code punctuation in
 * the stored number do not matter.
 */
export function phoneLast4Matches(storedPhone: string, last4: string): boolean {
  if (!/^\d{4}$/.test(last4)) return false;
  const stored = digitsOnly(storedPhone ?? "");
  if (stored.length < 7) return false;
  const tail = Buffer.from(stored.slice(-4));
  const presented = Buffer.from(last4);
  return timingSafeEqual(tail, presented);
}

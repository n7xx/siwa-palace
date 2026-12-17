import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Resend signs webhooks through Svix: headers svix-id, svix-timestamp and
 * svix-signature (space-separated `v1,<base64>` entries). The signature is
 * HMAC-SHA256 over `{id}.{timestamp}.{rawBody}`, keyed by the base64-decoded
 * part of the `whsec_` endpoint secret. Verification must run over the exact
 * raw bytes received, before any JSON parsing or re-serialization.
 */

/** Svix replay tolerance: reject timestamps further than this from now. */
export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300;

export interface WebhookSignatureHeaders {
  id?: string | string[] | undefined;
  timestamp?: string | string[] | undefined;
  signature?: string | string[] | undefined;
}

const single = (value: string | string[] | undefined): string | undefined =>
  typeof value === "string" && value.length > 0 && value.length <= 512 ? value : undefined;

/** Decode a `whsec_` secret to its key bytes, or null when malformed. */
export function decodeWebhookSecret(secret: string): Buffer | null {
  if (!secret.startsWith("whsec_")) return null;
  const encoded = secret.slice("whsec_".length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  const key = Buffer.from(encoded, "base64");
  // Round-trip check rejects non-canonical encodings Buffer would tolerate.
  if (key.length < 16 || key.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
    return null;
  }
  return key;
}

export function verifyResendWebhookSignature(options: {
  secret: string;
  headers: WebhookSignatureHeaders;
  rawBody: string;
  nowSeconds?: number;
}): boolean {
  const key = decodeWebhookSecret(options.secret);
  const id = single(options.headers.id);
  const timestamp = single(options.headers.timestamp);
  const signature = single(options.headers.signature);
  if (!key || !id || !timestamp || !signature) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  const sentAt = Number(timestamp);
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - sentAt) > WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${options.rawBody}`)
    .digest();
  for (const entry of signature.split(" ")) {
    const [version, encoded] = entry.split(",", 2);
    if (version !== "v1" || !encoded) continue;
    const candidate = Buffer.from(encoded, "base64");
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      return true;
    }
  }
  return false;
}

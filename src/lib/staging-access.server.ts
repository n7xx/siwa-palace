import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Optional private-staging gate.
 *
 * When APP_ENV=staging and STAGING_ACCESS_PASSWORD_SHA256 is set to the
 * lowercase hex SHA-256 of the owner-chosen password, every SSR/API request
 * must present HTTP Basic credentials for user "staging". The password itself
 * is never stored in the image, repository, or Dokploy environment.
 * Static assets are served by Nitro before src/server.ts, so this protects
 * pages and APIs, not already-public bundled asset URLs. Production is never
 * gated by this module. An unset/invalid hash leaves staging unchanged so a
 * bad rollout cannot lock the owner out before the secret is configured.
 * The sole exception is POST /api/webhooks/resend (see below).
 */
export function stagingAccessResponse(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): Response | null {
  if (env["APP_ENV"] !== "staging") return null;
  const expectedHex = env["STAGING_ACCESS_PASSWORD_SHA256"]?.trim().toLowerCase();
  if (!expectedHex || !/^[a-f0-9]{64}$/.test(expectedHex)) return null;

  // Resend cannot present Basic credentials. Its Svix signature is verified
  // by the backend before any event is processed, so this exact method+path
  // bypasses the staging gate; every lookalike stays gated.
  if (request.method === "POST") {
    try {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/webhooks/resend") return null;
    } catch {
      // Malformed URL: fall through to the credential check.
    }
  }

  const authorization = request.headers.get("authorization") ?? "";
  const [scheme, encoded] = authorization.split(" ", 2);
  if (scheme?.toLowerCase() === "basic" && encoded) {
    try {
      const decoded = Buffer.from(encoded, "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      const username = separator >= 0 ? decoded.slice(0, separator) : "";
      const password = separator >= 0 ? decoded.slice(separator + 1) : "";
      const actual = createHash("sha256").update(password).digest();
      const expected = Buffer.from(expectedHex, "hex");
      if (username === "staging" && timingSafeEqual(actual, expected)) return null;
    } catch {
      // Fall through to the same generic challenge.
    }
  }

  return new Response("Staging is private.", {
    status: 401,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "www-authenticate": 'Basic realm="Siwa Palace staging", charset="UTF-8"',
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow, noarchive",
    },
  });
}

/**
 * Shared Content-Security-Policy construction.
 *
 * This module is deliberately dependency-free so both the runtime web
 * server (security-headers.server.ts) and the build-time Nitro route
 * rules in vite.config.ts use exactly the same policy. Nitro applies its
 * route-rule headers after the application handler, including to dynamic
 * HTML, so a second hard-coded copy there silently overrides the runtime
 * policy.
 *
 * In independent-API mode the browser only ever talks to this origin
 * (same-origin /api proxy, SSE included) plus Cloudflare Turnstile, so
 * connect-src is pinned to exactly that: a broad https:/wss: allowance
 * would let any injected script exfiltrate to an arbitrary origin.
 * Legacy mode still needs Supabase https/wss, so it keeps the broad
 * value until that path is deleted. Only the exact publishable cutover
 * flag value "true" selects the narrow policy, matching
 * resolveIndependentApiEnabled. At runtime compose passes the flag as
 * BACKEND_API_ENABLED because Vite statically replaces VITE_-prefixed
 * process.env reads in the server bundle; the VITE_ name remains the
 * build-time value (Docker build argument, read by vite.config.ts for
 * the Nitro route rules) and a fallback for non-bundled execution.
 */
export function contentSecurityPolicy(
  env: Record<string, string | undefined> = process.env,
): string {
  const independentApi =
    env["BACKEND_API_ENABLED"] === "true" || env["VITE_BACKEND_API_ENABLED"] === "true";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' https://accounts.google.com https://appleid.apple.com",
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    independentApi
      ? "connect-src 'self' https://challenges.cloudflare.com"
      : "connect-src 'self' https: wss:",
    "frame-src https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
}

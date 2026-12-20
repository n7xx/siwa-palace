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
 * The browser only ever talks to this origin (same-origin /api proxy,
 * SSE included) plus Cloudflare Turnstile, so connect-src is pinned to
 * exactly that in every mode: a broad https:/wss: allowance would let
 * any injected script exfiltrate to an arbitrary origin. The env
 * argument is retained for callers that pass deployment values, but no
 * environment value can widen connect-src.
 */
export function contentSecurityPolicy(
  _env: Record<string, string | undefined> = process.env,
): string {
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
    "connect-src 'self' https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com https://www.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
}

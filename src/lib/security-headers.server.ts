/**
 * Web-tier security headers and crawler policy.
 *
 * Staging must never be indexed: an explicit APP_ENV=staging or a staging.*
 * hostname adds X-Robots-Tag to every response and makes /robots.txt deny
 * all crawlers. Production keeps a normal robots file and sitemap.
 */

/**
 * In independent-API mode the browser only ever talks to this origin
 * (same-origin /api proxy, SSE included) plus Cloudflare Turnstile, so
 * connect-src is pinned to exactly that: a broad https:/wss: allowance
 * would let any injected script exfiltrate to an arbitrary origin.
 * Legacy mode still needs Supabase https/wss, so it keeps the broad
 * value until that path is deleted. The flag is the same publishable
 * build-time value the bundle uses; compose also passes it at runtime
 * so this server code can read it. Missing or non-"true" keeps the
 * legacy policy, matching resolveIndependentApiEnabled. The runtime
 * copy uses the non-VITE name BACKEND_API_ENABLED: Vite statically
 * replaces VITE_-prefixed process.env reads in the server bundle with
 * build-time values, so a VITE_ name can never see the container
 * environment (verified live on staging 2026-12-17: runtime flag was
 * "true" yet the broad policy shipped). The VITE_ name stays as a
 * fallback for non-bundled execution.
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

const PERMISSIONS_POLICY =
  "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()";

export function isStagingRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env["APP_ENV"]?.trim().toLowerCase() === "staging") return true;
  try {
    const hostname = new URL(request.url).hostname.toLowerCase();
    return hostname === "staging.siwapalace.com" || hostname.startsWith("staging.");
  } catch {
    return false;
  }
}

export function securityHeaders(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Headers {
  const headers = new Headers({
    "content-security-policy": contentSecurityPolicy(env),
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": PERMISSIONS_POLICY,
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  });
  const appEnv = env["APP_ENV"]?.trim().toLowerCase();
  let https = appEnv === "staging" || appEnv === "production";
  if (!https) {
    try {
      https = new URL(request.url).protocol === "https:";
    } catch {
      https = false;
    }
  }
  if (https) {
    headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
  if (isStagingRequest(request, env)) {
    headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  }
  return headers;
}

export function applySecurityHeaders(
  response: Response,
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of securityHeaders(request, env)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const PUBLIC_PATHS = [
  "/",
  "/rooms",
  "/book",
  "/about",
  "/destination",
  "/gallery",
  "/faq",
  "/contact",
] as const;

function siteOrigin(request: Request, env: Record<string, string | undefined>): string {
  const configured = env["PUBLIC_SITE_URL"]?.trim() || env["VITE_SITE_URL"]?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // Fall through to the request origin.
    }
  }
  return new URL(request.url).origin;
}

export function crawlerResponse(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return null;
  }
  const staging = isStagingRequest(request, env);
  const origin = siteOrigin(request, env);

  if (pathname === "/robots.txt") {
    const body = staging
      ? "User-agent: *\nDisallow: /\n"
      : [
          "User-agent: *",
          "Allow: /",
          "Disallow: /admin",
          "Disallow: /account",
          "Disallow: /auth",
          "Disallow: /book/checkout",
          "Disallow: /book/confirmation",
          "Disallow: /manage",
          "Disallow: /reset-password",
          "",
          `Sitemap: ${origin}/sitemap.xml`,
          "",
        ].join("\n");
    return applySecurityHeaders(
      new Response(request.method === "HEAD" ? null : body, {
        headers: {
          "cache-control": "public, max-age=3600",
          "content-type": "text/plain; charset=utf-8",
        },
      }),
      request,
      env,
    );
  }

  if (pathname === "/sitemap.xml") {
    if (staging) {
      return applySecurityHeaders(
        new Response(request.method === "HEAD" ? null : "Not found\n", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        }),
        request,
        env,
      );
    }
    const urls = PUBLIC_PATHS.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join("\n");
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
    return applySecurityHeaders(
      new Response(request.method === "HEAD" ? null : body, {
        headers: {
          "cache-control": "public, max-age=3600",
          "content-type": "application/xml; charset=utf-8",
        },
      }),
      request,
      env,
    );
  }

  return null;
}

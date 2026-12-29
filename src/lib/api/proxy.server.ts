/**
 * Same-origin `/api` proxy for the web tier (server-only).
 *
 * Topology: browser -> web (this proxy) -> backend on the private app
 * network (`API_INTERNAL_URL`, e.g. http://backend:3001 in staging compose).
 * The backend joins no edge network and publishes no port; the browser only
 * ever sees same-origin `/api/...` paths and never learns the backend
 * address. All live flows target `/api` on the independent backend; the
 * retired hosted backend has no code path through this proxy.
 *
 * SSRF / boundary rules enforced here, fail-closed:
 * - The upstream origin comes only from the operator-set `API_INTERNAL_URL`
 *   environment variable, never from the request. It must be a bare
 *   http(s) origin (no credentials, path, query, or fragment) and must not
 *   point at a cloud metadata address. Unset or invalid means `/api`
 *   answers a generic 503; the internal address is never reflected in a
 *   response body or header.
 * - Only an explicit allowlist of method + path pairs is forwarded: the
 *   routes the backend actually registers (see backend/src/routes and the
 *   Better Auth handler under `/api/auth/*`). Everything else under `/api`
 *   is a generic 404, including `/api/healthz` and `/api/readyz`, which stay
 *   private to the container network. Adding a backend route means adding
 *   it here in the same reviewed change.
 * - Paths with percent-encoding, backslashes, empty segments (`//`), dot
 *   segments, or characters outside `[A-Za-z0-9._~-]` per segment are
 *   rejected before routing, so no encoding trick can smuggle a different
 *   upstream path. The target URL is rebuilt from the validated origin plus
 *   the validated pathname and the original query string.
 * - Request headers are allowlisted (accept, accept-language, content-type,
 *   cookie, origin, referer, user-agent). Host, forwarding headers
 *   (`x-forwarded-*`, `forwarded`, `x-real-ip`), hop-by-hop headers, and
 *   credential headers (`authorization`, api keys, ...) are stripped, so a
 *   client cannot spoof its address or leak another service's token to the
 *   backend. Origin is passed through verbatim and never synthesized: the
 *   backend's trusted-origin guard stays meaningful.
 * - Only the backend's own cookies cross in either direction: the auth
 *   layer uses cookie prefix `siwa` (backend/src/auth.ts), so request
 *   cookies are filtered to `(__Secure-|__Host-)?siwa.*` and unrelated
 *   site cookies never reach the backend. Response `Set-Cookie` values are
 *   forwarded individually (never comma-joined) with any `Domain`
 *   attribute removed, binding them to the public host the browser sees.
 * - Redirects are manual: the proxy never follows an upstream redirect
 *   (which could bounce into the private network or an OAuth provider from
 *   the server side). A `Location` pointing at the internal backend host is
 *   rewritten to a same-origin relative path; other http(s) locations (the
 *   OAuth provider, the public app origin) pass through for the browser.
 * - Bodies are capped at 1 MiB (matching the backend body limit) and only
 *   JSON or form-encoded payloads are accepted; upstream calls time out
 *   after 30 s and failures surface as a generic 502 with no internal
 *   detail.
 *
 * Client IP: in compose the web tier is reachable only through Traefik
 * (one trusted hop, TRUST_FORWARDED_CLIENT_IP=true). The proxy then takes
 * the last x-forwarded-for entry (the address Traefik itself observed; any
 * client-supplied prefix is ignored) or x-real-ip, validates it, and sets
 * x-siwa-client-ip for the backend, which honors it only under
 * TRUST_CLIENT_IP_HEADER=true on the private app network. Without the env
 * flag no client IP is forwarded and backend rate limits fall back to the
 * shared web-tier address. Never forward raw client forwarding headers.
 */

/** Matches the backend Fastify bodyLimit (backend/src/app.ts). */
export const API_PROXY_MAX_BODY_BYTES = 1_048_576;
export const API_PROXY_TIMEOUT_MS = 30_000;

/** Exact method + path pairs registered by the backend. */
const EXACT_ROUTES = new Set([
  "GET /api/public/site",
  "GET /api/public/google-reviews",
  "GET /api/public/rooms",
  "GET /api/admin/exchange-rates",
  "POST /api/public/contact",
  "POST /api/webhooks/resend",
  "POST /api/public/quote",
  "GET /api/public/availability",
  "POST /api/public/holds",
  "POST /api/public/reservations",
  "POST /api/public/reservations/lookup",
  "POST /api/public/reservations/cancellation-request",
  "POST /api/public/reservations/date-change-preview",
  "POST /api/public/reservations/date-change-request",
  "GET /api/public/events",
  "GET /api/me",
  "PATCH /api/me/profile",
  "GET /api/me/reservations",
  "GET /api/me/support-chat",
  "GET /api/me/support-chat/unread-count",
  "POST /api/me/support-chat/messages",
  "POST /api/me/support-chat/read",
  "GET /api/support-chat/guest",
  "POST /api/support-chat/guest/messages",
  "POST /api/support-chat/guest/read",
  "GET /api/admin/support-chat/conversations",
  "GET /api/admin/support-chat/unread-count",
  "GET /api/me/events",
  // Password-only reauth (backend 0044): Google/passkey reauth and
  // Sudo Mode routes are retired and stay unlisted, so they 404 at
  // the proxy even before the backend. Google sign-in/linking below
  // in AUTH_ROUTES is unaffected.
  "POST /api/reauth",
  "POST /api/me/revoke-all-sessions",
  "POST /api/me/set-password",
  "POST /api/me/change-password",
  "POST /api/auth/team/sign-in",
  "POST /api/bootstrap/claim",
  "POST /api/invitations/accept",
  "POST /api/email-change/confirm",
  "POST /api/admin/invitations",
  "POST /api/admin/invitations/resend-pending",
  "GET /api/admin/invitations",
  "POST /api/admin/translate",
  "POST /api/admin/roles/revoke",
  "GET /api/admin/reservations",
  "GET /api/admin/channel-accounts",
  "GET /api/admin/calendar-colors",
  "POST /api/admin/calendar-colors",
  "POST /api/admin/reservations",
  "GET /api/admin/contact-messages",
  "GET /api/admin/dashboard",
  "GET /api/admin/users",
  "POST /api/admin/users",
  "GET /api/admin/users/trash",
  "GET /api/admin/team-profiles",
  "POST /api/admin/exports/audit",
  "GET /api/admin/audit-events",
  "GET /api/admin/events",
  "GET /api/admin/payments",
  "POST /api/admin/payments",
  "GET /api/admin/tab-receipts",
  "POST /api/admin/tab-receipts",
  "GET /api/admin/storage/objects",
  "POST /api/admin/storage/objects",
  "GET /api/admin/ops/status",
  "GET /api/admin/ops/email-outbox",
  "POST /api/admin/ops/email-outbox/flush",
  "POST /api/admin/ops/email-preview",
  "POST /api/admin/ops/storage/sweep",
]);

/** Admin CRUD resources (backend/src/routes/admin-crud.ts). */
const CRUD_RESOURCES = [
  "room-categories",
  "physical-rooms",
  "rate-plans",
  "inventory-blocks",
  "site-content",
  "faqs",
  "gallery-categories",
  "gallery-items",
] as const;
for (const resource of CRUD_RESOURCES) {
  EXACT_ROUTES.add(`GET /api/admin/${resource}`);
  EXACT_ROUTES.add(`POST /api/admin/${resource}`);
}
for (const settings of ["booking-settings", "site-settings", "notification-settings"]) {
  EXACT_ROUTES.add(`GET /api/admin/${settings}`);
  EXACT_ROUTES.add(`PATCH /api/admin/${settings}`);
}

/** Parameterized backend routes; ids are restricted to a safe charset. */
const PARAM_ROUTES: ReadonlyArray<{ method: string; pattern: RegExp }> = [
  { method: "POST", pattern: /^\/api\/admin\/invitations\/[A-Za-z0-9_-]+\/revoke$/ },
  { method: "POST", pattern: /^\/api\/admin\/invitations\/[A-Za-z0-9_-]+\/resend$/ },
  { method: "POST", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/revoke-sessions$/ },
  { method: "POST", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/disable$/ },
  { method: "POST", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/enable$/ },
  { method: "POST", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/reset-password$/ },
  { method: "DELETE", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+$/ },
  { method: "POST", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/restore$/ },
  { method: "DELETE", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/permanent$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/profile$/ },
  { method: "POST", pattern: /^\/api\/admin\/users\/[A-Za-z0-9_-]+\/email-change$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/status$/ },
  { method: "GET", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/messages$/ },
  { method: "POST", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/messages$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/channel-settings\/[A-Za-z0-9_-]+$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/payout-received$/ },
  {
    method: "POST",
    pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/collect-balance$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/(archive|restore)$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/tab-payment-verified$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/tab-payment-link\/send$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/me\/reservations\/[A-Za-z0-9_-]+\/tab-payment-link\/seen$/,
  },
  { method: "PATCH", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/reschedule$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+\/guest-details$/ },
  { method: "POST", pattern: /^\/api\/admin\/ops\/email-outbox\/[A-Za-z0-9_-]+\/retry$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/contact-messages\/[A-Za-z0-9_-]+\/status$/ },
  { method: "POST", pattern: /^\/api\/admin\/contact-messages\/[A-Za-z0-9_-]+\/reply$/ },
  {
    method: "GET",
    pattern: /^\/api\/admin\/support-chat\/conversations\/[A-Za-z0-9_-]+\/messages$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/support-chat\/conversations\/[A-Za-z0-9_-]+\/messages$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/support-chat\/conversations\/[A-Za-z0-9_-]+\/read$/,
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/support-chat\/conversations\/[A-Za-z0-9_-]+\/status$/,
  },
  {
    method: "DELETE",
    pattern: /^\/api\/admin\/support-chat\/conversations\/[A-Za-z0-9_-]+$/,
  },
  { method: "DELETE", pattern: /^\/api\/admin\/contact-messages\/[A-Za-z0-9_-]+$/ },
  { method: "POST", pattern: /^\/api\/public\/holds\/[A-Za-z0-9_-]+\/release$/ },
  { method: "GET", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/reservations\/[A-Za-z0-9_-]+$/ },
  { method: "GET", pattern: /^\/api\/admin\/payments\/[A-Za-z0-9_-]+$/ },
  { method: "PATCH", pattern: /^\/api\/admin\/payments\/[A-Za-z0-9_-]+$/ },
  { method: "POST", pattern: /^\/api\/admin\/tab-receipts\/[A-Za-z0-9_-]+\/void$/ },
  { method: "GET", pattern: /^\/api\/admin\/storage\/objects\/[A-Za-z0-9_-]+$/ },
  { method: "POST", pattern: /^\/api\/admin\/storage\/objects\/[A-Za-z0-9_-]+\/sign$/ },
  { method: "DELETE", pattern: /^\/api\/admin\/storage\/objects\/[A-Za-z0-9_-]+$/ },
  { method: "GET", pattern: /^\/api\/storage\/objects\/[A-Za-z0-9_-]+\/download$/ },
  ...CRUD_RESOURCES.flatMap((resource) =>
    (["GET", "PATCH", "DELETE"] as const).map((method) => ({
      method,
      pattern: new RegExp(`^/api/admin/${resource}/[A-Za-z0-9_-]+$`),
    })),
  ),
];

/** SSE streams: long-lived, so no proxy timeout and Last-Event-ID crosses. */
const EVENT_ROUTES = new Set([
  "GET /api/public/events",
  "GET /api/admin/events",
  "GET /api/me/events",
]);
/** Binary upload (admin storage): streamed, capped at the backend video limit. */
const UPLOAD_ROUTE = "POST /api/admin/storage/objects";
export const API_PROXY_MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const UPLOAD_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
]);

/**
 * Better Auth endpoints the product actually uses (contracts.ts,
 * contracts-core.ts, and the Google callback / verification links).
 * Everything else Better Auth registers (update-user, change-email,
 * change/set-password, revoke-*, list-sessions, delete-user, ...)
 * stays unreachable: sensitive account actions go through the custom
 * reauth-gated, audited routes instead. Apple is skipped by owner
 * decision, so its callback is not listed.
 */
const AUTH_ROUTES = new Set([
  "POST /api/auth/sign-in/email",
  "POST /api/auth/sign-up/email",
  "POST /api/auth/request-password-reset",
  "POST /api/auth/reset-password",
  "POST /api/auth/send-verification-email",
  "POST /api/auth/sign-in/social",
  "POST /api/auth/link-social",
  "POST /api/auth/unlink-account",
  "POST /api/auth/sign-out",
  "GET /api/auth/list-accounts",
  "GET /api/auth/verify-email",
  "GET /api/auth/callback/google",
  // Apple stays unconfigured/skipped; its form_post callback path is
  // retained so enabling it later needs no proxy change. Better Auth
  // refuses it while no Apple provider is configured.
  "POST /api/auth/callback/apple",
]);

const SEGMENT_PATTERN = /^[A-Za-z0-9._~-]+$/;
const COOKIE_NAME_PATTERN = /^(?:__Secure-|__Host-)?siwa\./;

const REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "origin",
  "referer",
  "user-agent",
  // Documented backend contract headers: single-use reauth grants for
  // privileged actions and the bootstrap idempotency key. Both are
  // opaque, caller-minted values the backend hashes before storage;
  // they are not credentials for any other service.
  "x-reauth-grant",
  "x-support-guest-token",
  "idempotency-key",
  // SSE resume cursor; an opaque event id minted by the backend.
  "last-event-id",
] as const;

const RESPONSE_HEADERS = [
  "cache-control",
  "content-security-policy",
  "cross-origin-opener-policy",
  "cross-origin-resource-policy",
  "permissions-policy",
  "strict-transport-security",
  "x-frame-options",
  "x-robots-tag",
  "content-disposition",
  "content-type",
  "etag",
  "last-modified",
  "referrer-policy",
  "retry-after",
  "vary",
  "x-content-type-options",
  "x-retry-after",
] as const;

const ACCEPTED_MEDIA_TYPES = new Set(["application/json", "application/x-www-form-urlencoded"]);

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-fA-F:]+$/;
export function isValidIp(value: string): boolean {
  if (IPV4.test(value)) return value.split(".").every((o) => Number(o) <= 255);
  return value.includes(":") && IPV6.test(value) && value.length <= 45;
}

/** Last-hop client IP from Traefik forwarding headers, or null. */
export function trustedClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const hops = (forwarded ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  const last = hops[hops.length - 1];
  if (last && isValidIp(last)) return last;
  const real = request.headers.get("x-real-ip")?.trim();
  return real && isValidIp(real) ? real : null;
}

export interface ApiProxyOptions {
  /** Defaults to TRUST_FORWARDED_CLIENT_IP=true (compose/Traefik only). */
  trustForwardedClientIp?: boolean;
  /** Defaults to process.env.API_INTERNAL_URL. Server-only; never exposed. */
  internalUrl?: string | null;
  /** Injectable for tests; defaults to the global fetch. */
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/** True when the web tier should hand this request to the API proxy. */
export function isApiProxyRequest(request: Request): boolean {
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return false;
  }
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Validate the operator-configured upstream. Returns a bare origin URL, or
 * null when unset/invalid (the proxy then fails closed with 503). Private
 * and loopback hosts are expected here (container DNS / local dev); cloud
 * metadata endpoints are rejected as a misconfiguration guard.
 */
export function resolveApiInternalUrl(raw: string | null | undefined): URL | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.pathname !== "/" || url.search || url.hash) return null;
  const host = url.hostname.toLowerCase();
  if (!host || host === "0.0.0.0" || host === "::" || host === "metadata.google.internal") {
    return null;
  }
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return null;
  return new URL(url.origin);
}

/** Allowlist check on an already shape-validated pathname. */
export function isAllowedApiRoute(method: string, pathname: string): boolean {
  // Defense in depth for the staging-only dashboard login: production web
  // tier refuses to proxy it at all, and the backend independently 404s
  // outside APP_ENV=staging. Bracket access keeps this a runtime read.
  if (
    method === "POST" &&
    pathname === "/api/auth/staging-dashboard/sign-in" &&
    process.env["APP_ENV"] === "staging"
  ) {
    return true;
  }
  if (EXACT_ROUTES.has(`${method} ${pathname}`)) return true;
  // "trash" is a reserved segment under /admin/users, never a user
  // id: DELETE /admin/users/trash must not fall through to the
  // move-to-trash route as if "trash" were an account id.
  if (/^\/api\/admin\/users\/trash(?:\/|$)/.test(pathname)) return false;
  if (PARAM_ROUTES.some((route) => route.method === method && route.pattern.test(pathname))) {
    return true;
  }
  return AUTH_ROUTES.has(`${method} ${pathname}`);
}

function isSafeApiPathname(pathname: string): boolean {
  if (!pathname.startsWith("/api/")) return false;
  if (/[%\\]/.test(pathname)) return false;
  for (const segment of pathname.slice(1).split("/")) {
    if (segment === "." || segment === ".." || !SEGMENT_PATTERN.test(segment)) return false;
  }
  return true;
}

function filterRequestCookies(header: string | null): string | undefined {
  if (!header) return undefined;
  const kept: string[] = [];
  for (const part of header.split(";")) {
    const pair = part.trim();
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(pair)) continue;
    if (COOKIE_NAME_PATTERN.test(name)) kept.push(pair);
  }
  return kept.length > 0 ? kept.join("; ") : undefined;
}

function sanitizeSetCookie(value: string): string | null {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  const parts = value.split(";").map((part) => part.trim());
  const pair = parts[0] ?? "";
  const eq = pair.indexOf("=");
  if (eq <= 0 || !COOKIE_NAME_PATTERN.test(pair.slice(0, eq).trim())) return null;
  const attributes = parts
    .slice(1)
    .filter((attribute) => attribute !== "" && !/^domain\s*=/i.test(attribute));
  return [pair, ...attributes].join("; ");
}

function sanitizeLocation(value: string, internal: URL): string | null {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f\\]/.test(value)) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // Never send the browser to the private backend host; keep it same-origin.
  if (url.hostname.toLowerCase() === internal.hostname.toLowerCase()) {
    return `${url.pathname}${url.search}${url.hash}`;
  }
  return url.toString();
}

function proxyError(status: number, code: string, message: string): Response {
  return Response.json(
    { error: { code, message } },
    {
      status,
      headers: {
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
        "x-robots-tag": "noindex, nofollow, noarchive",
      },
    },
  );
}

async function readBodyCapped(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > API_PROXY_MAX_BODY_BYTES) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > API_PROXY_MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function handleApiProxy(
  request: Request,
  options: ApiProxyOptions = {},
): Promise<Response> {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return proxyError(404, "not_found", "Not found");
  }
  // Reject smuggled separators in the raw URL before any normalization can
  // hide them (the URL parser rewrites backslashes for http(s) URLs).
  if (request.url.includes("\\") || !isSafeApiPathname(url.pathname)) {
    return proxyError(404, "not_found", "Not found");
  }
  if (!isAllowedApiRoute(request.method, url.pathname)) {
    return proxyError(404, "not_found", "Not found");
  }

  const internal = resolveApiInternalUrl(
    options.internalUrl === undefined ? process.env["API_INTERNAL_URL"] : options.internalUrl,
  );
  if (!internal) {
    return proxyError(503, "api_unavailable", "API unavailable");
  }

  const routeKey = `${request.method} ${url.pathname}`;
  const isUpload = routeKey === UPLOAD_ROUTE;
  const mediaType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (isUpload && (!mediaType || !UPLOAD_MEDIA_TYPES.has(mediaType))) {
    return proxyError(415, "unsupported_media_type", "Unsupported media type");
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (isUpload && Number.isFinite(declaredLength) && declaredLength > API_PROXY_MAX_UPLOAD_BYTES) {
    return proxyError(413, "file_too_large", "File too large");
  }
  const hasBodyMethod = request.method !== "GET" && request.method !== "HEAD";
  // Uploads stream through (the backend enforces its own byte cap and
  // magic-byte type check); JSON/form bodies stay buffered and capped.
  const body = hasBodyMethod && !isUpload ? await readBodyCapped(request) : new Uint8Array(0);
  if (body === null) {
    return proxyError(413, "payload_too_large", "Payload too large");
  }
  if (body.byteLength > 0 && (!mediaType || !ACCEPTED_MEDIA_TYPES.has(mediaType))) {
    return proxyError(415, "unsupported_media_type", "Unsupported media type");
  }
  const uploadBody = isUpload && hasBodyMethod ? request.body : null;

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    if (name === "content-type" && body.byteLength === 0 && !uploadBody) continue;
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Svix signature headers cross only to the Resend webhook route, where
  // the backend verifies them over the raw body; they are not credentials
  // for any other service and mean nothing on other routes.
  if (routeKey === "POST /api/webhooks/resend") {
    for (const name of ["svix-id", "svix-timestamp", "svix-signature"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
  }
  const cookie = filterRequestCookies(request.headers.get("cookie"));
  if (cookie) headers.set("cookie", cookie);
  const trustForwarded =
    options.trustForwardedClientIp ?? process.env["TRUST_FORWARDED_CLIENT_IP"] === "true";
  if (trustForwarded) {
    const ip = trustedClientIp(request);
    if (ip) headers.set("x-siwa-client-ip", ip);
  }

  const target = new URL(`${url.pathname}${url.search}`, internal);
  if (target.origin !== internal.origin || !target.pathname.startsWith("/api/")) {
    return proxyError(404, "not_found", "Not found");
  }

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? API_PROXY_TIMEOUT_MS;
  let upstream: Response;
  try {
    const isEventStream = EVENT_ROUTES.has(routeKey);
    upstream = await fetchFn(target, {
      method: request.method,
      headers,
      ...(uploadBody
        ? // Node fetch requires duplex for streamed request bodies.
          { body: uploadBody, duplex: "half" }
        : body.byteLength > 0
          ? { body }
          : {}),
      redirect: "manual",
      // SSE streams are long-lived by design; the client disconnect
      // (request.signal) is their only lifetime bound.
      signal: isEventStream
        ? request.signal
        : AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
    } as RequestInit);
  } catch {
    // No internal address, error text, or stack detail leaves the server.
    return proxyError(502, "bad_gateway", "API unavailable");
  }

  const responseHeaders = new Headers();
  // Content-Length crosses only for signed downloads, where the body is
  // byte-identical; elsewhere the runtime recomputes it.
  if (/^\/api\/storage\/objects\/[A-Za-z0-9_-]+\/download$/.test(url.pathname)) {
    const length = upstream.headers.get("content-length");
    if (length) responseHeaders.set("content-length", length);
  }
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  const location = upstream.headers.get("location");
  if (location) {
    const sanitized = sanitizeLocation(location, internal);
    if (sanitized) responseHeaders.set("location", sanitized);
  }
  const setCookies =
    typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  for (const value of setCookies) {
    const sanitized = sanitizeSetCookie(value);
    if (sanitized) responseHeaders.append("set-cookie", sanitized);
  }
  if (!responseHeaders.has("cache-control")) responseHeaders.set("cache-control", "no-store");
  if (!responseHeaders.has("x-content-type-options")) {
    responseHeaders.set("x-content-type-options", "nosniff");
  }
  if (!responseHeaders.has("referrer-policy")) {
    responseHeaders.set("referrer-policy", "no-referrer");
  }
  responseHeaders.set("x-robots-tag", "noindex, nofollow, noarchive");

  const nullBodyStatus =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
  return new Response(nullBodyStatus ? null : upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

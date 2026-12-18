import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Optional private-staging gate.
 *
 * When APP_ENV=staging and STAGING_ACCESS_PASSWORD_SHA256 is set to the
 * lowercase hex SHA-256 of the owner-chosen password, browsers sign in
 * through a same-origin HTML form using the unchanged username "staging"
 * and the same password. Success sets a signed, HttpOnly, Secure,
 * SameSite=Lax cookie. The password itself is never stored in the image,
 * repository, or Dokploy environment.
 *
 * HTTP Basic credentials remain accepted for health checks, uptime probes,
 * Lighthouse, and other automation, but anonymous browser requests no
 * longer receive a WWW-Authenticate challenge, so password managers can
 * fill the HTML form. Static assets are served by Nitro before
 * src/server.ts, so this protects pages and APIs, not already-public
 * bundled asset URLs. Production is never gated by this module. An
 * unset/invalid hash leaves staging unchanged so a bad rollout cannot lock
 * the owner out before the secret is configured.
 *
 * The single anonymous exception is POST /api/webhooks/resend: Resend cannot
 * present staging credentials, and the backend verifies the Svix signature
 * fail-closed (503 without RESEND_WEBHOOK_SECRET), so the gate must not
 * swallow bounce/complaint deliveries before they reach that check.
 */

export const STAGING_ACCESS_PATH = "/staging-access";
export const STAGING_ACCESS_COOKIE = "__Host-siwa-staging-access";

const COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const MAX_FORM_BYTES = 4096;
const FAILURE_LIMIT = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

type FailureBucket = { count: number; resetAt: number };
const failures = new Map<string, FailureBucket>();

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function safeNext(value: string | null, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  try {
    const parsed = new URL(value, "https://staging.invalid");
    if (parsed.origin !== "https://staging.invalid") return fallback;
    if (parsed.pathname === STAGING_ACCESS_PATH) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

function requestNext(url: URL): string {
  if (url.pathname === STAGING_ACCESS_PATH) return safeNext(url.searchParams.get("next"));
  return safeNext(`${url.pathname}${url.search}`);
}

function loginPage(next: string, error = false): string {
  const nextValue = escapeHtml(next);
  const errorHtml = error
    ? '<p class="error" role="alert">بيانات الدخول غير صحيحة. حاول مرة أخرى.</p>'
    : "";
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <title>دخول Staging | Siwa Palace</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f4efe6;color:#2b2118;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{width:min(100%,420px);background:#fffdf8;border:1px solid #e3d5bd;border-radius:20px;padding:32px;box-shadow:0 18px 50px rgb(70 48 20/.14)}
    h1{margin:0 0 8px;font-size:28px}p{margin:0 0 24px;color:#6f5d49;line-height:1.7}.error{padding:12px 14px;border-radius:12px;background:#fff0ed;color:#9b2c1f}
    label{display:block;margin:18px 0 8px;font-weight:700}input{width:100%;padding:13px 14px;border:1px solid #cdbb9c;border-radius:12px;background:#fff;color:#2b2118;font:inherit;direction:ltr;text-align:left}
    input:focus{outline:3px solid rgb(176 124 55/.28);border-color:#a97832}button{width:100%;margin-top:24px;padding:13px 16px;border:0;border-radius:12px;background:#7a5526;color:#fff;font:inherit;font-weight:800;cursor:pointer}button:hover{background:#65451e}
  </style>
</head>
<body>
  <main>
    <h1>Staging خاص</h1>
    <p>ادخل بيانات بوابة Staging للمتابعة.</p>
    ${errorHtml}
    <form method="post" action="${STAGING_ACCESS_PATH}">
      <input type="hidden" name="next" value="${nextValue}">
      <label for="username">اسم المستخدم</label>
      <input id="username" name="username" type="text" autocomplete="username" required autofocus>
      <label for="password">كلمة المرور</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required>
      <button type="submit">دخول</button>
    </form>
  </main>
</body>
</html>`;
}

function gateHeaders(contentType: string): Headers {
  return new Headers({
    "content-type": contentType,
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow, noarchive",
  });
}

function loginResponse(request: Request, next: string, error = false): Response {
  return new Response(request.method === "HEAD" ? null : loginPage(next, error), {
    status: 401,
    headers: gateHeaders("text/html; charset=utf-8"),
  });
}

function passwordMatches(password: string, expectedHex: string): boolean {
  const actual = createHash("sha256").update(password).digest();
  const expected = Buffer.from(expectedHex, "hex");
  return timingSafeEqual(actual, expected);
}

function credentialsMatch(username: string, password: string, expectedHex: string): boolean {
  const passwordOk = passwordMatches(password, expectedHex);
  return username === "staging" && passwordOk;
}

function basicCredentialsMatch(request: Request, expectedHex: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const separator = authorization.indexOf(" ");
  if (separator < 0) return false;
  const scheme = authorization.slice(0, separator);
  const encoded = authorization.slice(separator + 1).trim();
  if (scheme.toLowerCase() !== "basic" || !encoded) return false;
  try {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const colon = decoded.indexOf(":");
    if (colon < 0) return false;
    return credentialsMatch(decoded.slice(0, colon), decoded.slice(colon + 1), expectedHex);
  } catch {
    return false;
  }
}

function cookieKey(expectedHex: string): Buffer {
  return createHash("sha256").update(`siwa-staging-access-cookie-v1:${expectedHex}`).digest();
}

function cookieSignature(payload: string, expectedHex: string): string {
  return createHmac("sha256", cookieKey(expectedHex)).update(payload).digest("base64url");
}

function issueCookie(expectedHex: string, now = Date.now()): string {
  const expiresAt = Math.floor(now / 1000) + COOKIE_MAX_AGE_SECONDS;
  const payload = `v1.${expiresAt}`;
  const value = `${payload}.${cookieSignature(payload, expectedHex)}`;
  return `${STAGING_ACCESS_COOKIE}=${value}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

function cookieMatches(request: Request, expectedHex: string, now = Date.now()): boolean {
  const cookieHeader = request.headers.get("cookie") ?? "";
  let value: string | undefined;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === STAGING_ACCESS_COOKIE) value = rest.join("=");
  }
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const expiresAt = Number(parts[1]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(now / 1000)) return false;
  const expected = Buffer.from(cookieSignature(`v1.${parts[1]}`, expectedHex));
  const actual = Buffer.from(parts[2] ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function failureKey(request: Request, env: NodeJS.ProcessEnv): string {
  if (env["TRUST_FORWARDED_CLIENT_IP"] === "true") {
    const hops = (request.headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((hop) => hop.trim())
      .filter(Boolean);
    const ip = hops.at(-1) || request.headers.get("x-real-ip")?.trim();
    if (ip && /^[0-9a-f:.]+$/i.test(ip)) return ip.toLowerCase();
  }
  return "shared";
}

function failureBucket(key: string, now: number): FailureBucket {
  const existing = failures.get(key);
  if (existing && existing.resetAt > now) return existing;
  if (failures.size > 1000) {
    for (const [candidate, bucket] of failures) {
      if (bucket.resetAt <= now) failures.delete(candidate);
    }
  }
  const bucket = { count: 0, resetAt: now + FAILURE_WINDOW_MS };
  failures.set(key, bucket);
  return bucket;
}

function sameOriginPost(request: Request, url: URL): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

async function handleLoginPost(
  request: Request,
  url: URL,
  expectedHex: string,
  env: NodeJS.ProcessEnv,
): Promise<Response> {
  const fallbackNext = safeNext(url.searchParams.get("next"));
  if (!sameOriginPost(request, url)) return loginResponse(request, fallbackNext, true);

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_FORM_BYTES) {
    return new Response("Request too large.", {
      status: 413,
      headers: gateHeaders("text/plain; charset=utf-8"),
    });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return loginResponse(request, fallbackNext, true);
  }
  const username = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? ""), fallbackNext);
  if (username.length > 128 || password.length > 1024) {
    return loginResponse(request, next, true);
  }

  const key = failureKey(request, env);
  const now = Date.now();
  const bucket = failureBucket(key, now);
  if (bucket.count >= FAILURE_LIMIT) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    const response = loginResponse(request, next, true);
    response.headers.set("retry-after", String(retryAfter));
    return new Response(response.body, { status: 429, headers: response.headers });
  }

  if (!credentialsMatch(username, password, expectedHex)) {
    bucket.count += 1;
    return loginResponse(request, next, true);
  }

  failures.delete(key);
  const headers = gateHeaders("text/plain; charset=utf-8");
  headers.set("location", next);
  headers.set("set-cookie", issueCookie(expectedHex, now));
  return new Response(null, { status: 303, headers });
}

export async function stagingAccessResponse(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Response | null> {
  if (env["APP_ENV"] !== "staging") return null;

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return new Response("Staging is private.", {
      status: 401,
      headers: gateHeaders("text/plain; charset=utf-8"),
    });
  }

  if (request.method === "POST" && url.pathname === "/api/webhooks/resend") return null;

  const expectedHex = env["STAGING_ACCESS_PASSWORD_SHA256"]?.trim().toLowerCase();
  if (!expectedHex || !/^[a-f0-9]{64}$/.test(expectedHex)) return null;

  if (cookieMatches(request, expectedHex) || basicCredentialsMatch(request, expectedHex)) {
    return null;
  }

  if (url.pathname === STAGING_ACCESS_PATH && request.method === "POST") {
    return handleLoginPost(request, url, expectedHex, env);
  }

  if (request.method === "GET" || request.method === "HEAD") {
    return loginResponse(request, requestNext(url));
  }

  return new Response("Staging is private.", {
    status: 401,
    headers: gateHeaders("text/plain; charset=utf-8"),
  });
}

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  handleApiProxy,
  isAllowedApiRoute,
  isApiProxyRequest,
  resolveApiInternalUrl,
} from "@/lib/api/proxy.server";

const INTERNAL = "http://backend:3001";
const APP = "https://staging.example.com";

function upstreamJson(body: unknown = { ok: true }, init: ResponseInit = {}): Response {
  return Response.json(body, init);
}

function mockFetch(response: Response | (() => Promise<Response>)) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    typeof response === "function" ? response() : response,
  );
}

describe("resolveApiInternalUrl", () => {
  it("accepts a bare http(s) origin for the private backend", () => {
    expect(resolveApiInternalUrl(INTERNAL)?.origin).toBe(INTERNAL);
    expect(resolveApiInternalUrl("http://127.0.0.1:3001/")?.origin).toBe("http://127.0.0.1:3001");
    expect(resolveApiInternalUrl("https://backend.internal")?.origin).toBe(
      "https://backend.internal",
    );
  });

  it("fails closed on unset or malformed values", () => {
    for (const raw of [
      undefined,
      null,
      "",
      "backend:3001",
      "ftp://backend:3001",
      "http://user:pass@backend:3001",
      "http://backend:3001/api",
      "http://backend:3001/?next=/admin",
      "http://backend:3001/#fragment",
      "http://0.0.0.0:3001",
    ]) {
      expect(resolveApiInternalUrl(raw)).toBeNull();
    }
  });

  it("rejects cloud metadata addresses", () => {
    expect(resolveApiInternalUrl("http://169.254.169.254")).toBeNull();
    expect(resolveApiInternalUrl("http://metadata.google.internal")).toBeNull();
  });
});

describe("isApiProxyRequest / isAllowedApiRoute", () => {
  it("claims only /api paths for the proxy", () => {
    expect(isApiProxyRequest(new Request(`${APP}/api/me`))).toBe(true);
    expect(isApiProxyRequest(new Request(`${APP}/api`))).toBe(true);
    expect(isApiProxyRequest(new Request(`${APP}/rooms`))).toBe(false);
    expect(isApiProxyRequest(new Request(`${APP}/apix/me`))).toBe(false);
  });

  it("allowlists exactly the backend routes", () => {
    expect(isAllowedApiRoute("GET", "/api/public/rooms")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/auth/sign-in/email")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/auth/callback/google")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/abc-123/revoke-sessions")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/me/set-password")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/reauth")).toBe(true);
    // Retired in backend 0044: sudo, Google reauth, passkey step-up.
    expect(isAllowedApiRoute("POST", "/api/admin/sudo/open")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/google/start")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/passkey/start")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/me/passkeys")).toBe(false);
    expect(isAllowedApiRoute("PATCH", "/api/admin/reservations/abc-123/reschedule")).toBe(true);
    expect(isAllowedApiRoute("PATCH", "/api/admin/reservations/abc-123/guest-details")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/ops/status")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/ops/email-outbox")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/ops/email-outbox/flush")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/ops/email-preview")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/ops/email-outbox/abc-123/retry")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/ops/storage/sweep")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/ops/email-outbox/abc-123")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/ops/storage/sweep")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/reservations/abc-123/reschedule")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/healthz")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/readyz")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/me")).toBe(false);
    expect(isAllowedApiRoute("PUT", "/api/auth/sign-in/email")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin")).toBe(false);
  });

  it("allowlists only the Better Auth endpoints the product uses", () => {
    for (const route of [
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
      "POST /api/auth/callback/apple",
    ]) {
      const [method, pathname] = route.split(" ");
      expect(isAllowedApiRoute(method!, pathname!), route).toBe(true);
    }
    // Sensitive Better Auth endpoints the UI never offers must stay
    // unreachable; they bypass the reauth-gated, audited custom routes.
    for (const route of [
      "POST /api/auth/update-user",
      "POST /api/auth/change-email",
      "POST /api/auth/change-password",
      "POST /api/auth/set-password",
      "POST /api/auth/revoke-sessions",
      "POST /api/auth/revoke-other-sessions",
      "POST /api/auth/revoke-session",
      "POST /api/auth/delete-user",
      "POST /api/auth/verify-password",
      "GET /api/auth/get-session",
      "GET /api/auth/list-sessions",
      "GET /api/auth/ok",
      "GET /api/auth/callback/apple",
      "GET /api/auth/sign-in/email",
      "POST /api/auth/list-accounts",
    ]) {
      const [method, pathname] = route.split(" ");
      expect(isAllowedApiRoute(method!, pathname!), route).toBe(false);
    }
  });

  it("allowlists every route the backend registers", () => {
    // A backend route missing here 404s at the web tier and never reaches
    // Fastify (that hid DELETE /api/admin/contact-messages/:id). Parse the
    // literal registrations plus the admin CRUD/settings expansions so a
    // new backend route fails this test until the proxy allows it.
    const backendSrc = join(process.cwd(), "backend", "src");
    const routeFiles = [
      join(backendSrc, "app.ts"),
      ...readdirSync(join(backendSrc, "routes"))
        .filter((name) => name.endsWith(".ts"))
        .map((name) => join(backendSrc, "routes", name)),
    ];
    const registered: Array<[string, string]> = [];
    for (const file of routeFiles) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/app\.(get|post|put|patch|delete)\("([^"]+)"/g)) {
        registered.push([match[1]!.toUpperCase(), match[2]!]);
      }
    }
    const crud = readFileSync(join(backendSrc, "routes", "admin-crud.ts"), "utf8");
    const resources = [
      "room-categories",
      "physical-rooms",
      "rate-plans",
      "inventory-blocks",
      "site-content",
      "faqs",
      "gallery-categories",
      "gallery-items",
    ];
    const settings = ["booking-settings", "site-settings", "notification-settings"];
    for (const path of [...resources, ...settings]) {
      expect(crud).toContain(`path: "${path}"`);
    }
    for (const resource of resources) {
      registered.push(
        ["GET", `/api/admin/${resource}`],
        ["POST", `/api/admin/${resource}`],
        ["GET", `/api/admin/${resource}/:id`],
        ["PATCH", `/api/admin/${resource}/:id`],
        ["DELETE", `/api/admin/${resource}/:id`],
      );
    }
    for (const setting of settings) {
      registered.push(["GET", `/api/admin/${setting}`], ["PATCH", `/api/admin/${setting}`]);
    }
    // Health probes stay private to the container network by design.
    const publicRoutes = registered.filter(([, path]) => path.startsWith("/api/"));
    expect(publicRoutes.length).toBeGreaterThan(80);
    // The staging dashboard login is intentionally proxy-allowed only in
    // staging; scan the full backend surface under that environment.
    const previousAppEnv = process.env["APP_ENV"];
    let blocked: Array<[string, string]>;
    try {
      process.env["APP_ENV"] = "staging";
      blocked = publicRoutes.filter(
        ([method, path]) => !isAllowedApiRoute(method, path.replace(":id", "abc-123")),
      );
    } finally {
      if (previousAppEnv === undefined) delete process.env["APP_ENV"];
      else process.env["APP_ENV"] = previousAppEnv;
    }
    expect(blocked).toEqual([]);
    expect(isAllowedApiRoute("DELETE", "/api/admin/contact-messages/abc-123")).toBe(true);
  });
});

describe("handleApiProxy forwarding", () => {
  it("forwards an allowlisted GET with query, sanitized headers, and filtered cookies", async () => {
    const fetchFn = mockFetch(upstreamJson({ rooms: [] }));
    const request = new Request(`${APP}/api/public/rooms?lang=ar`, {
      headers: {
        accept: "application/json",
        authorization: "Bearer should-not-cross",
        cookie: "siwa.session_token=abc; sb-access-token=leak; __Secure-siwa.state=xyz; theme=dark",
        host: "evil.example.com",
        "x-api-key": "should-not-cross",
        "x-forwarded-for": "203.0.113.9",
        "x-forwarded-host": "evil.example.com",
        "x-real-ip": "203.0.113.9",
      },
    });

    const response = await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ rooms: [] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [target, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    expect(target.toString()).toBe("http://backend:3001/api/public/rooms?lang=ar");
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    const headers = new Headers(init.headers);
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("cookie")).toBe("siwa.session_token=abc; __Secure-siwa.state=xyz");
    expect(headers.has("authorization")).toBe(false);
    expect(headers.has("host")).toBe(false);
    expect(headers.has("x-api-key")).toBe(false);
    expect(headers.has("x-forwarded-for")).toBe(false);
    expect(headers.has("x-forwarded-host")).toBe(false);
    expect(headers.has("x-real-ip")).toBe(false);
  });

  it("forwards a JSON POST with the browser Origin verbatim, never synthesized", async () => {
    const fetchFn = mockFetch(upstreamJson({ id: "r1" }, { status: 201 }));
    const request = new Request(`${APP}/api/public/reservations`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP },
      body: JSON.stringify({ roomId: "r1" }),
    });

    const response = await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn });

    expect(response.status).toBe(201);
    const [, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("origin")).toBe(APP);
    expect(headers.get("content-type")).toBe("application/json");
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe('{"roomId":"r1"}');
  });

  it("allows a bodyless POST (sign-out shape) without a content type", async () => {
    const fetchFn = mockFetch(upstreamJson({ success: true }));
    const request = new Request(`${APP}/api/auth/sign-out`, {
      method: "POST",
      headers: { origin: APP, cookie: "siwa.session_token=abc" },
    });

    const response = await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn });

    expect(response.status).toBe(200);
    const [, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has("content-type")).toBe(false);
  });

  it("forwards documented reauth-grant and idempotency headers only", async () => {
    const fetchFn = mockFetch(upstreamJson());
    const request = new Request(`${APP}/api/admin/roles/revoke`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: APP,
        "x-reauth-grant": "grant-value",
        "idempotency-key": "bootstrap-key",
        authorization: "Bearer should-not-cross",
      },
      body: JSON.stringify({ userId: "u2", role: "staff" }),
    });
    expect((await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn })).status).toBe(200);
    const [, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("x-reauth-grant")).toBe("grant-value");
    expect(headers.get("idempotency-key")).toBe("bootstrap-key");
    expect(headers.has("authorization")).toBe(false);
  });

  it("forwards Svix headers only to the Resend webhook route, body byte-identical", async () => {
    const fetchFn = mockFetch(upstreamJson({ received: true }));
    const raw = '{ "type": "email.bounced",  "data": {"email_id": "m1"} }';
    const request = new Request(`${APP}/api/webhooks/resend`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "svix-id": "msg_1",
        "svix-timestamp": "1614265330",
        "svix-signature": "v1,abc",
      },
      body: raw,
    });
    expect((await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn })).status).toBe(200);
    const [, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("svix-id")).toBe("msg_1");
    expect(headers.get("svix-signature")).toBe("v1,abc");
    // Signature covers exact bytes: no re-serialization in the proxy.
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe(raw);

    const otherFetch = mockFetch(upstreamJson());
    const other = new Request(`${APP}/api/public/quote`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP, "svix-id": "msg_1" },
      body: "{}",
    });
    await handleApiProxy(other, { internalUrl: INTERNAL, fetchFn: otherFetch });
    const [, otherInit] = otherFetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(new Headers(otherInit.headers).has("svix-id")).toBe(false);
  });

  it("allows booking, CRUD, events and storage routes but not unknown ones", async () => {
    const { isAllowedApiRoute } = await import("@/lib/api/proxy.server");
    for (const [method, path] of [
      ["POST", "/api/public/quote"],
      ["GET", "/api/public/availability"],
      ["POST", "/api/public/reservations/lookup"],
      ["POST", "/api/public/reservations/cancellation-request"],
      ["POST", "/api/public/reservations/date-change-preview"],
      ["POST", "/api/public/reservations/date-change-request"],
      ["GET", "/api/public/events"],
      ["GET", "/api/admin/events"],
      ["GET", "/api/admin/room-categories"],
      ["PATCH", "/api/admin/room-categories/abc-123"],
      ["GET", "/api/admin/gallery-categories"],
      ["POST", "/api/admin/gallery-categories"],
      ["PATCH", "/api/admin/gallery-categories/abc-123"],
      ["DELETE", "/api/admin/gallery-categories/abc-123"],
      ["DELETE", "/api/admin/gallery-items/abc-123"],
      ["PATCH", "/api/admin/site-settings"],
      ["POST", "/api/admin/payments"],
      ["GET", "/api/admin/users"],
      ["POST", "/api/admin/storage/objects"],
      ["GET", "/api/storage/objects/abc-123/download"],
    ] as const) {
      expect(isAllowedApiRoute(method, path), `${method} ${path}`).toBe(true);
    }
    expect(isAllowedApiRoute("DELETE", "/api/admin/reservations/abc-123")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/public/reservations/cancel")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/secrets")).toBe(false);
  });

  it("rejects non-media uploads before forwarding", async () => {
    const fetchFn = mockFetch(upstreamJson());
    const request = new Request(`${APP}/api/admin/storage/objects?filename=x.html`, {
      method: "POST",
      headers: { "content-type": "text/html", origin: APP },
      body: "<script></script>",
    });
    expect((await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn })).status).toBe(415);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("forwards parameterized admin routes and Apple form_post callbacks", async () => {
    const fetchFn = mockFetch(upstreamJson());
    const patch = new Request(`${APP}/api/admin/reservations/9f2c-uuid/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: APP },
      body: JSON.stringify({ status: "confirmed" }),
    });
    expect((await handleApiProxy(patch, { internalUrl: INTERNAL, fetchFn })).status).toBe(200);

    const form = new Request(`${APP}/api/auth/callback/apple`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "code=abc&state=xyz",
    });
    expect((await handleApiProxy(form, { internalUrl: INTERNAL, fetchFn })).status).toBe(200);
    const [, init] = fetchFn.mock.calls[1] as unknown as [URL, RequestInit];
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe("code=abc&state=xyz");
  });
});

describe("handleApiProxy response sanitization", () => {
  it("passes multiple Set-Cookie values individually, stripping Domain and foreign cookies", async () => {
    const upstream = upstreamJson({ ok: true });
    upstream.headers.append(
      "set-cookie",
      "siwa.session_token=abc; Domain=backend; Path=/; HttpOnly; Secure; SameSite=Lax",
    );
    upstream.headers.append("set-cookie", "__Secure-siwa.state=xyz; Path=/; HttpOnly");
    upstream.headers.append("set-cookie", "tracking=1; Path=/");
    const fetchFn = mockFetch(upstream);

    const response = await handleApiProxy(new Request(`${APP}/api/me`), {
      internalUrl: INTERNAL,
      fetchFn,
    });

    expect(response.headers.getSetCookie()).toEqual([
      "siwa.session_token=abc; Path=/; HttpOnly; Secure; SameSite=Lax",
      "__Secure-siwa.state=xyz; Path=/; HttpOnly",
    ]);
  });

  it("does not follow redirects and rewrites an internal Location to same-origin", async () => {
    const fetchFn = mockFetch(
      new Response(null, {
        status: 302,
        headers: { location: "http://backend:3001/api/auth/callback/google?code=abc" },
      }),
    );
    const response = await handleApiProxy(new Request(`${APP}/api/auth/callback/google`), {
      internalUrl: INTERNAL,
      fetchFn,
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/api/auth/callback/google?code=abc");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("passes an external OAuth provider Location through for the browser", async () => {
    const fetchFn = mockFetch(
      new Response(null, {
        status: 302,
        headers: { location: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x" },
      }),
    );
    const response = await handleApiProxy(
      new Request(`${APP}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: APP },
        body: JSON.stringify({ provider: "google" }),
      }),
      {
        internalUrl: INTERNAL,
        fetchFn,
      },
    );
    expect(response.headers.get("location")).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth?client_id=x",
    );
  });

  it("strips hop-by-hop and server headers and defaults security headers", async () => {
    const fetchFn = mockFetch(
      upstreamJson(
        { ok: true },
        {
          headers: {
            connection: "keep-alive",
            "content-length": "999",
            server: "backend-internal",
            "x-powered-by": "Fastify",
          },
        },
      ),
    );
    const response = await handleApiProxy(new Request(`${APP}/api/me`), {
      internalUrl: INTERNAL,
      fetchFn,
    });
    expect(response.headers.has("connection")).toBe(false);
    expect(response.headers.has("content-length")).toBe(false);
    expect(response.headers.has("server")).toBe(false);
    expect(response.headers.has("x-powered-by")).toBe(false);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("handleApiProxy rejection (SSRF and boundary)", () => {
  it("404s unknown paths, private health routes, and wrong methods without calling upstream", async () => {
    const fetchFn = mockFetch(upstreamJson());
    for (const request of [
      new Request(`${APP}/api`),
      new Request(`${APP}/api/healthz`),
      new Request(`${APP}/api/readyz`),
      new Request(`${APP}/api/admin`),
      new Request(`${APP}/api/me`, { method: "DELETE" }),
      new Request(`${APP}/api/public/rooms`, { method: "POST", body: "{}" }),
      new Request(`${APP}/api/auth`),
    ]) {
      const response = await handleApiProxy(request, { internalUrl: INTERNAL, fetchFn });
      expect(response.status).toBe(404);
      const text = await response.text();
      expect(text).not.toContain("backend");
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("404s encoded, traversal, and separator-smuggling paths without calling upstream", async () => {
    const fetchFn = mockFetch(upstreamJson());
    for (const path of [
      "/api/%2e%2e/healthz",
      "/api/auth/%2e%2e/%2e%2e/healthz",
      "/api/admin/users/a%2Fb/revoke-sessions",
      "/api//me",
      "/api/auth//sign-in",
      "/api/me%00",
    ]) {
      const response = await handleApiProxy(new Request(`${APP}${path}`), {
        internalUrl: INTERNAL,
        fetchFn,
      });
      expect(response.status, path).toBe(404);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("forwards a dot segment only as its normalized, allowlisted path", async () => {
    // The URL parser normalizes /api/auth/./list-accounts to the exact path
    // before the proxy sees it; the rebuilt upstream target is that exact
    // allowlisted path, never a traversal outside /api.
    const fetchFn = mockFetch(upstreamJson());
    const response = await handleApiProxy(new Request(`${APP}/api/auth/./list-accounts`), {
      internalUrl: INTERNAL,
      fetchFn,
    });
    expect(response.status).toBe(200);
    const [target] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    expect(target.toString()).toBe("http://backend:3001/api/auth/list-accounts");
  });

  it("503s generically when the internal URL is unset or invalid, leaking nothing", async () => {
    const fetchFn = mockFetch(upstreamJson());
    for (const internalUrl of [null, "", "http://169.254.169.254", "not a url"]) {
      const response = await handleApiProxy(new Request(`${APP}/api/me`), {
        internalUrl,
        fetchFn,
      });
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(text).not.toContain("169.254");
      expect(text).not.toContain("API_INTERNAL_URL");
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("502s generically when the upstream fails, without the internal address", async () => {
    const fetchFn = mockFetch(async () => {
      throw new Error("connect ECONNREFUSED backend:3001");
    });
    const response = await handleApiProxy(new Request(`${APP}/api/me`), {
      internalUrl: INTERNAL,
      fetchFn,
    });
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain("backend");
    expect(text).not.toContain("ECONNREFUSED");
  });

  it("413s oversized bodies and 415s unsupported media types before calling upstream", async () => {
    const fetchFn = mockFetch(upstreamJson());
    const oversized = new Request(`${APP}/api/public/contact`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP },
      body: JSON.stringify({ message: "x".repeat(1_100_000) }),
    });
    expect((await handleApiProxy(oversized, { internalUrl: INTERNAL, fetchFn })).status).toBe(413);

    const multipart = new Request(`${APP}/api/public/contact`, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x", origin: APP },
      body: "--x--",
    });
    expect((await handleApiProxy(multipart, { internalUrl: INTERNAL, fetchFn })).status).toBe(415);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  STAGING_ACCESS_COOKIE,
  STAGING_ACCESS_PATH,
  stagingAccessResponse,
} from "@/lib/staging-access.server";

const password = "owner-chosen-test-password";
const env = {
  APP_ENV: "staging",
  STAGING_ACCESS_PASSWORD_SHA256: createHash("sha256").update(password).digest("hex"),
} as NodeJS.ProcessEnv;

function request(headers: HeadersInit = {}, path = "/", method = "GET") {
  return new Request(`https://staging.siwapalace.com${path}`, { method, headers });
}

function loginRequest(username: string, candidate: string, next = "/admin/users") {
  const body = new URLSearchParams({ username, password: candidate, next });
  return new Request(`https://staging.siwapalace.com${STAGING_ACCESS_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: "https://staging.siwapalace.com",
    },
    body,
  });
}

describe("private staging access", () => {
  it("shows a fillable HTML form instead of a Basic Auth prompt", async () => {
    const response = await stagingAccessResponse(request({}, "/admin/users?tab=invites"), env);
    expect(response?.status).toBe(401);
    expect(response?.headers.get("www-authenticate")).toBeNull();
    expect(response?.headers.get("content-type")).toContain("text/html");
    expect(response?.headers.get("x-robots-tag")).toContain("noindex");
    const html = await response?.text();
    expect(html).toContain(`<form method="post" action="${STAGING_ACCESS_PATH}">`);
    expect(html).toContain('name="username"');
    expect(html).toContain('autocomplete="username"');
    expect(html).toContain('name="password"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html).toContain('value="/admin/users?tab=invites"');
  });

  it("accepts the unchanged staging username and password and sets a secure cookie", async () => {
    const response = await stagingAccessResponse(loginRequest("staging", password), env);
    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe("/admin/users");
    const setCookie = response?.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${STAGING_ACCESS_COOKIE}=v1.`);
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).not.toContain(password);

    const cookie = setCookie.split(";")[0] ?? "";
    expect(await stagingAccessResponse(request({ cookie }, "/admin/users"), env)).toBeNull();
    expect(
      (await stagingAccessResponse(request({ cookie: `${cookie}x` }, "/admin/users"), env))?.status,
    ).toBe(401);
  });

  it("rejects wrong form credentials without changing the username or password", async () => {
    const wrongUser = await stagingAccessResponse(loginRequest("admin", password), env);
    const wrongPassword = await stagingAccessResponse(loginRequest("staging", "wrong"), env);
    expect(wrongUser?.status).toBe(401);
    expect(wrongPassword?.status).toBe(401);
    expect(wrongUser?.headers.get("set-cookie")).toBeNull();
    expect(await wrongPassword?.text()).toContain("بيانات الدخول غير صحيحة");
  });

  it("prevents open redirects and cross-origin login posts", async () => {
    const redirect = await stagingAccessResponse(
      loginRequest("staging", password, "https://example.com/admin"),
      env,
    );
    expect(redirect?.headers.get("location")).toBe("/");

    const crossOrigin = loginRequest("staging", password);
    crossOrigin.headers.set("origin", "https://example.com");
    const rejected = await stagingAccessResponse(crossOrigin, env);
    expect(rejected?.status).toBe(401);
    expect(rejected?.headers.get("set-cookie")).toBeNull();
  });

  it("keeps Basic credentials working for automation without challenging browsers", async () => {
    const valid = `Basic ${Buffer.from(`staging:${password}`).toString("base64")}`;
    const wrongUser = `Basic ${Buffer.from(`admin:${password}`).toString("base64")}`;
    const wrongPassword = `Basic ${Buffer.from("staging:wrong").toString("base64")}`;
    expect(await stagingAccessResponse(request({ authorization: valid }), env)).toBeNull();
    expect((await stagingAccessResponse(request({ authorization: wrongUser }), env))?.status).toBe(
      401,
    );
    expect(
      (await stagingAccessResponse(request({ authorization: wrongPassword }), env))?.status,
    ).toBe(401);
  });

  it("exempts only the signed Resend webhook POST from the gate", async () => {
    expect(
      await stagingAccessResponse(request({}, "/api/webhooks/resend", "POST"), env),
    ).toBeNull();
    expect((await stagingAccessResponse(request({}, "/api/webhooks/resend"), env))?.status).toBe(
      401,
    );
    expect(
      (await stagingAccessResponse(request({}, "/api/public/contact", "POST"), env))?.status,
    ).toBe(401);
    expect(
      (await stagingAccessResponse(request({}, "/api/webhooks/resend/extra", "POST"), env))?.status,
    ).toBe(401);
  });

  it("never gates production or unconfigured staging", async () => {
    expect(await stagingAccessResponse(request(), { ...env, APP_ENV: "production" })).toBeNull();
    expect(
      await stagingAccessResponse(request(), { APP_ENV: "staging" } as NodeJS.ProcessEnv),
    ).toBeNull();
    expect(
      await stagingAccessResponse(request(), {
        APP_ENV: "staging",
        STAGING_ACCESS_PASSWORD_SHA256: "not-a-hash",
      } as NodeJS.ProcessEnv),
    ).toBeNull();
  });

  it("keeps the web image healthcheck alive behind the gate", () => {
    const dockerfile = readFileSync("Dockerfile", "utf8");
    expect(dockerfile).toContain("process.env.APP_ENV === 'staging'");
    expect(dockerfile).toContain("STAGING_ACCESS_PASSWORD_SHA256");
    expect(dockerfile).toContain("gated && r.status === 401");
    expect(dockerfile).toContain("r.status === 200");
  });
});

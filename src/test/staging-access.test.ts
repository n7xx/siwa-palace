import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { stagingAccessResponse } from "@/lib/staging-access.server";

const password = "owner-chosen-test-password";
const env = {
  APP_ENV: "staging",
  STAGING_ACCESS_PASSWORD_SHA256: createHash("sha256").update(password).digest("hex"),
} as NodeJS.ProcessEnv;

function request(authorization?: string, path = "/", method = "GET") {
  return new Request(`https://staging.siwapalace.com${path}`, {
    method,
    headers: authorization ? { authorization } : {},
  });
}

describe("private staging access", () => {
  it("challenges anonymous staging requests", () => {
    const response = stagingAccessResponse(request(), env);
    expect(response?.status).toBe(401);
    expect(response?.headers.get("www-authenticate")).toContain("Basic");
    expect(response?.headers.get("x-robots-tag")).toContain("noindex");
  });

  it("accepts only the staging user with the configured password", () => {
    const valid = `Basic ${Buffer.from(`staging:${password}`).toString("base64")}`;
    const wrongUser = `Basic ${Buffer.from(`admin:${password}`).toString("base64")}`;
    const wrongPassword = `Basic ${Buffer.from("staging:wrong").toString("base64")}`;
    expect(stagingAccessResponse(request(valid), env)).toBeNull();
    expect(stagingAccessResponse(request(wrongUser), env)?.status).toBe(401);
    expect(stagingAccessResponse(request(wrongPassword), env)?.status).toBe(401);
  });

  it("exempts only the exact Resend webhook POST", () => {
    expect(
      stagingAccessResponse(request(undefined, "/api/webhooks/resend", "POST"), env),
    ).toBeNull();
    for (const [path, method] of [
      ["/api/webhooks/resend", "GET"],
      ["/api/webhooks/resend/", "POST"],
      ["/api/webhooks/resend/extra", "POST"],
      ["/api/webhooks", "POST"],
    ] as const) {
      expect(stagingAccessResponse(request(undefined, path, method), env)?.status).toBe(401);
    }
  });

  it("never gates production or an unconfigured staging hash", () => {
    expect(stagingAccessResponse(request(), { ...env, APP_ENV: "production" })).toBeNull();
    expect(
      stagingAccessResponse(request(), { APP_ENV: "staging" } as NodeJS.ProcessEnv),
    ).toBeNull();
    expect(
      stagingAccessResponse(request(), {
        APP_ENV: "staging",
        STAGING_ACCESS_PASSWORD_SHA256: "not-a-hash",
      } as NodeJS.ProcessEnv),
    ).toBeNull();
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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

  it("exempts only the signed Resend webhook POST from the gate", () => {
    const webhook = new Request("https://staging.siwapalace.com/api/webhooks/resend", {
      method: "POST",
    });
    expect(stagingAccessResponse(webhook, env)).toBeNull();
    const webhookGet = new Request("https://staging.siwapalace.com/api/webhooks/resend");
    expect(stagingAccessResponse(webhookGet, env)?.status).toBe(401);
    const otherPost = new Request("https://staging.siwapalace.com/api/public/contact", {
      method: "POST",
    });
    expect(stagingAccessResponse(otherPost, env)?.status).toBe(401);
    const lookalike = new Request("https://staging.siwapalace.com/api/webhooks/resend/extra", {
      method: "POST",
    });
    expect(stagingAccessResponse(lookalike, env)?.status).toBe(401);
  });

  it("never gates production or unconfigured staging", () => {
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

  it("keeps the web image healthcheck alive behind the gate", () => {
    // The anonymous HEALTHCHECK probe receives the gate 401 on private
    // staging; the Dockerfile must accept it only under the same gate
    // condition, or Docker marks the healthy web container unhealthy.
    const dockerfile = readFileSync("Dockerfile", "utf8");
    expect(dockerfile).toContain("process.env.APP_ENV === 'staging'");
    expect(dockerfile).toContain("STAGING_ACCESS_PASSWORD_SHA256");
    expect(dockerfile).toContain("gated && r.status === 401");
    expect(dockerfile).toContain("r.status === 200");
  });
});

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { stagingAccessResponse } from "@/lib/staging-access.server";

const password = "owner-chosen-test-password";
const env = {
  APP_ENV: "staging",
  STAGING_ACCESS_PASSWORD_SHA256: createHash("sha256").update(password).digest("hex"),
} as NodeJS.ProcessEnv;

function request(authorization?: string) {
  return new Request("https://staging.siwapalace.com/", {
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

  it("accepts only the staging user and configured password", () => {
    const good = Buffer.from(`staging:${password}`).toString("base64");
    const wrong = Buffer.from("staging:wrong-password").toString("base64");
    expect(stagingAccessResponse(request(`Basic ${good}`), env)).toBeNull();
    expect(stagingAccessResponse(request(`Basic ${wrong}`), env)?.status).toBe(401);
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
    expect(stagingAccessResponse(request(), { APP_ENV: "staging" })).toBeNull();
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import { isStagingOnlyPath } from "@/lib/security-headers.server";
import { stagingAccessResponse } from "@/lib/staging-access.server";

const read = (path: string) => readFileSync(path, "utf8");

describe("staging dashboard username login", () => {
  it("keeps username/password off the guest auth page, on its own staging page", () => {
    const guestForm = read("src/components/AuthForm.tsx");
    expect(guestForm).not.toContain("staging-dashboard");
    expect(guestForm).not.toContain("Staging Dashboard");
    expect(guestForm).toContain('social("google")');
    const authRoute = read("src/routes/auth.index.tsx");
    expect(authRoute).not.toContain("staging-dashboard");
    expect(authRoute).not.toContain("StagingDashboardLogin");
    const form = read("src/components/StagingDashboardLogin.tsx");
    expect(form).toContain('import.meta.env.VITE_APP_ENV === "staging"');
    expect(form).toContain("if (!showStagingDashboardLogin)");
    expect(form).toContain('id="staging-dashboard-username"');
    expect(form).toContain('id="staging-dashboard-password"');
    expect(form).toContain("/api/auth/staging-dashboard/sign-in");
    const stagingRoute = read("src/routes/staging-dashboard.tsx");
    expect(stagingRoute).toContain('"/staging-dashboard"');
    expect(stagingRoute).toContain('import.meta.env.VITE_APP_ENV === "staging"');
    expect(stagingRoute).toContain("throw notFound()");
    expect(read("docker-compose.staging.yml")).toContain("VITE_APP_ENV: staging");
    expect(read("docker-compose.production.yml")).toContain("VITE_APP_ENV: production");
    expect(read("docker-compose.production.yml")).not.toContain("STAGING_ACCESS_PASSWORD_SHA256");
  });

  it("answers the staging page with 404 outside APP_ENV=staging", () => {
    const page = (path: string) => new Request(`https://siwapalace.com${path}`);
    for (const env of [{ APP_ENV: "production" }, { APP_ENV: "development" }, {}]) {
      expect(isStagingOnlyPath(page("/staging-dashboard"), env)).toBe(true);
      expect(isStagingOnlyPath(page("/staging-dashboard/"), env)).toBe(true);
      expect(isStagingOnlyPath(page("/staging-dashboard?next=%2Faccount"), env)).toBe(true);
    }
    expect(isStagingOnlyPath(page("/staging-dashboard"), { APP_ENV: "staging" })).toBe(false);
    expect(isStagingOnlyPath(page("/auth"), { APP_ENV: "production" })).toBe(false);
    expect(isStagingOnlyPath(page("/staging-dashboardx"), { APP_ENV: "production" })).toBe(false);
    // The server boundary turns the predicate into a real 404 response.
    const server = read("src/server.ts");
    expect(server).toContain("isStagingOnlyPath(request)");
    expect(server).toContain("renderErrorPage(404)");
  });

  it("keeps the staging page behind the private staging gate in staging", async () => {
    const password = "synthetic-staging-password";
    const env = {
      APP_ENV: "staging",
      STAGING_ACCESS_PASSWORD_SHA256: createHash("sha256").update(password).digest("hex"),
    };
    const anonymous = await stagingAccessResponse(
      new Request("https://staging.siwapalace.com/staging-dashboard"),
      env,
    );
    expect(anonymous?.status).toBe(401);
    const authorized = await stagingAccessResponse(
      new Request("https://staging.siwapalace.com/staging-dashboard", {
        headers: {
          authorization: `Basic ${Buffer.from(`staging:${password}`).toString("base64")}`,
        },
      }),
      env,
    );
    expect(authorized).toBeNull();
  });

  it("proxies the staging sign-in endpoint only when APP_ENV=staging", () => {
    const previous = process.env["APP_ENV"];
    try {
      process.env["APP_ENV"] = "production";
      expect(isAllowedApiRoute("POST", "/api/auth/staging-dashboard/sign-in")).toBe(false);
      delete process.env["APP_ENV"];
      expect(isAllowedApiRoute("POST", "/api/auth/staging-dashboard/sign-in")).toBe(false);
      process.env["APP_ENV"] = "staging";
      expect(isAllowedApiRoute("POST", "/api/auth/staging-dashboard/sign-in")).toBe(true);
      expect(isAllowedApiRoute("GET", "/api/auth/staging-dashboard/sign-in")).toBe(false);
    } finally {
      if (previous === undefined) delete process.env["APP_ENV"];
      else process.env["APP_ENV"] = previous;
    }
  });
});

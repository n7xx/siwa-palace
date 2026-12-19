import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";

const read = (path: string) => readFileSync(path, "utf8");

describe("staging dashboard username login", () => {
  it("keeps username/password off the guest auth page, on its own staging page", () => {
    const guestForm = read("src/components/AuthForm.tsx");
    expect(guestForm).not.toContain("staging-dashboard");
    expect(guestForm).not.toContain("Staging Dashboard");
    expect(guestForm).toContain('social("google")');
    const form = read("src/components/StagingDashboardLogin.tsx");
    expect(form).toContain('import.meta.env.VITE_APP_ENV === "staging"');
    expect(form).toContain("if (!showStagingDashboardLogin)");
    expect(form).toContain('id="staging-dashboard-username"');
    expect(form).toContain('id="staging-dashboard-password"');
    expect(form).toContain("/api/auth/staging-dashboard/sign-in");
    expect(read("src/routes/staging-dashboard.tsx")).toContain('"/staging-dashboard"');
    expect(read("docker-compose.staging.yml")).toContain("VITE_APP_ENV: staging");
    expect(read("docker-compose.production.yml")).toContain("VITE_APP_ENV: production");
    expect(read("docker-compose.production.yml")).not.toContain("STAGING_ACCESS_PASSWORD_SHA256");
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

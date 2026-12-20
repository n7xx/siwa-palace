import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";

const read = (path: string) => readFileSync(path, "utf8");

describe("retired sudo, passkey and Google confirmation", () => {
  it("keeps every retired route unreachable through the proxy", () => {
    for (const [method, route] of [
      ["GET", "/api/me/passkeys"],
      ["POST", "/api/me/passkeys/register/options"],
      ["POST", "/api/me/passkeys/register/verify"],
      ["DELETE", "/api/me/passkeys/abc-123"],
      ["POST", "/api/reauth/passkey/start"],
      ["POST", "/api/reauth/passkey/complete"],
      ["POST", "/api/reauth/google/start"],
      ["POST", "/api/reauth/google/complete"],
      ["GET", "/api/admin/sudo/status"],
      ["POST", "/api/admin/sudo/open"],
      ["POST", "/api/admin/sudo/close"],
      ["GET", "/api/auth/passkey/list-user-passkeys"],
      ["POST", "/api/auth/passkey/verify-authentication"],
    ] as const) {
      expect(isAllowedApiRoute(method, route), `${method} ${route}`).toBe(false);
    }
  });

  it("removes the frontend contracts, UI and dependency", () => {
    const contracts = read("src/lib/api/contracts.ts");
    for (const retired of [
      "apiStartGoogleReauth",
      "apiCompleteGoogleReauth",
      "apiListPasskeys",
      "apiRegisterPasskey",
      "apiDeletePasskey",
      "apiPasskeyStepUp",
      "open_sudo",
    ]) {
      expect(contracts, retired).not.toContain(retired);
    }
    expect(existsSync("src/components/PasskeySettings.tsx")).toBe(false);
    expect(existsSync("src/components/admin/UserManagementSudoTrash.tsx")).toBe(false);
    expect(read("src/components/AccountSecurity.tsx")).not.toContain("PasskeySettings");
    expect(read("package.json")).not.toContain("@simplewebauthn/browser");
    expect(read("src/components/account-security-copy.ts").toLowerCase()).not.toContain("passkey");
  });

  it("keeps historical audit labels for past events", () => {
    const audit = read("src/lib/audit-logs.ts");
    expect(audit).toContain('"sudo.opened"');
    expect(audit).toContain('"passkey.registered"');
  });
});

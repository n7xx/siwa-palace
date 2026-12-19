import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiChangePassword,
  apiCreateTeamUser,
  apiResetTeamPassword,
  apiSignInTeam,
  parseApiMe,
} from "@/lib/api/contracts";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";

const read = (path: string) => readFileSync(path, "utf8");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("admin-created team credentials", () => {
  it("signs in by username and surfaces the forced password change", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        ok: true,
        user: {
          id: "u9",
          email: "",
          username: "desk.user",
          credentialKind: "username",
          emailVerified: false,
          mustChangePassword: true,
        },
        roles: ["staff"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiSignInTeam("desk.user", "temporary-password")).resolves.toEqual({
      id: "u9",
      email: "",
      emailVerified: false,
      username: "desk.user",
      credentialKind: "username",
      mustChangePassword: true,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/team/sign-in");
    expect(JSON.parse(String(init.body))).toEqual({
      identifier: "desk.user",
      password: "temporary-password",
    });
  });

  it("creates and resets team users only with the reauth grant header", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) =>
      String(input).includes("reset-password")
        ? Response.json({ ok: true, revokedSessions: 2 })
        : Response.json(
            {
              user: {
                id: "u10",
                name: "Desk",
                email: "",
                username: "desk.user",
                role: "staff",
                credentialKind: "username",
                emailVerified: false,
                mustChangePassword: true,
              },
              verificationEmailSent: false,
            },
            { status: 201 },
          ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      apiCreateTeamUser(
        {
          name: "Desk",
          role: "staff",
          username: "desk.user",
          password: "temporary-password",
          mustChangePassword: true,
        },
        "grant-1",
      ),
    ).resolves.toMatchObject({ username: "desk.user", emailVerified: false });
    await apiResetTeamPassword("u10", "another-temporary", true, "grant-2");
    await apiChangePassword("temporary-password", "own-password-123");
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]?.[0]).toBe("/api/admin/users");
    expect(new Headers(calls[0]?.[1].headers).get("x-reauth-grant")).toBe("grant-1");
    expect(calls[1]?.[0]).toBe("/api/admin/users/u10/reset-password");
    expect(new Headers(calls[1]?.[1].headers).get("x-reauth-grant")).toBe("grant-2");
    expect(calls[2]?.[0]).toBe("/api/me/change-password");
  });

  it("parses team identity without inventing a mailbox", () => {
    expect(
      parseApiMe({
        user: {
          id: "u9",
          email: "",
          emailVerified: false,
          username: "desk.user",
          credentialKind: "username",
          mustChangePassword: true,
        },
        roles: ["staff"],
        providers: ["credential"],
        profile: null,
      })?.user,
    ).toMatchObject({ email: "", username: "desk.user", mustChangePassword: true });
  });

  it("proxies exactly the new team routes in every environment", () => {
    const previous = process.env["APP_ENV"];
    try {
      process.env["APP_ENV"] = "production";
      expect(isAllowedApiRoute("POST", "/api/auth/team/sign-in")).toBe(true);
      expect(isAllowedApiRoute("POST", "/api/me/change-password")).toBe(true);
      expect(isAllowedApiRoute("POST", "/api/admin/users")).toBe(true);
      expect(isAllowedApiRoute("POST", "/api/admin/users/u10/reset-password")).toBe(true);
      expect(isAllowedApiRoute("GET", "/api/auth/team/sign-in")).toBe(false);
      expect(isAllowedApiRoute("DELETE", "/api/admin/users/u10/reset-password")).toBe(false);
      // The staging shortcut stays staging-only beside the real login.
      expect(isAllowedApiRoute("POST", "/api/auth/staging-dashboard/sign-in")).toBe(false);
    } finally {
      if (previous === undefined) delete process.env["APP_ENV"];
      else process.env["APP_ENV"] = previous;
    }
  });

  it("login form accepts email or username and forces the password change", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).toContain('ac(mode === "signin" ? "emailOrUsername" : "email")');
    expect(form).toContain("apiSignInTeam(address, password)");
    expect(form).toContain('id="auth-current-password"');
    expect(form).toContain('id="auth-new-password"');
    expect(form).toContain("apiChangePassword(currentPassword, newPassword)");
    // Staging login lives on its own staging-only page, never in the guest form.
    expect(form).not.toContain("staging-dashboard");
    expect(read("src/components/StagingDashboardLogin.tsx")).toContain(
      "if (!showStagingDashboardLogin)",
    );
  });

  it("users page creates username or email accounts and resets team passwords", () => {
    const page = read("src/routes/_authenticated/admin.users.tsx");
    expect(page).toContain('id="create-team-identifier"');
    expect(page).toContain('id="create-team-password"');
    expect(page).toContain("apiCreateTeamUser(");
    expect(page).toContain("apiResetTeamPassword(");
    expect(page).toContain('dc("mustChangePassword")');
    // The temporary password is never persisted for the Google round trip.
    const draft = page.slice(
      page.indexOf("CREATE_DRAFT_KEY,"),
      page.indexOf("CREATE_DRAFT_KEY,") + 500,
    );
    expect(draft).not.toContain("createPassword");
  });
});

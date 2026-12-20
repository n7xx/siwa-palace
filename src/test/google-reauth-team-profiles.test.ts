import { readFileSync } from "node:fs";
import { describe, expect, it, vi, afterEach } from "vitest";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import {
  apiCompleteGoogleReauth,
  apiListTeamProfiles,
  apiStartGoogleReauth,
  apiUpdateTeamProfile,
} from "@/lib/api/contracts";
import { reauthPasswordFieldVisible } from "@/lib/reauth-methods";

const usersPage = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
const adminLayout = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");

afterEach(() => vi.restoreAllMocks());

describe("Google reauth and team profiles", () => {
  it("allows only the exact new API routes through the proxy", () => {
    expect(isAllowedApiRoute("POST", "/api/reauth/google/start")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/google/complete")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/team-profiles")).toBe(true);
    expect(isAllowedApiRoute("PATCH", "/api/admin/users/user-1/profile")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/team-profiles")).toBe(false);
  });

  it("starts and completes Google reauth through the contract", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challenge: "challenge-1" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ grant: "grant-1", action: "delete_user", subjectId: "user-9" }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      apiStartGoogleReauth({ action: "delete_user", subjectId: "user-9" }),
    ).resolves.toBe("challenge-1");
    await expect(apiCompleteGoogleReauth("challenge-1")).resolves.toEqual({
      grant: "grant-1",
      action: "delete_user",
      subjectId: "user-9",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/reauth/google/start");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      purpose: "admin",
      action: "delete_user",
      subjectId: "user-9",
    });
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/reauth/google/complete");
  });

  it("parses and updates a complete team profile", async () => {
    const row = {
      id: "staff-1",
      name: "Staff One",
      email: "staff@example.invalid",
      email_verified: true,
      created_at: "2026-12-19T00:00:00.000Z",
      roles: ["staff"],
      providers: ["google"],
      full_name: "Staff One",
      phone: "+201000000000",
      country: "Egypt",
      avatar_url: "storage://11111111-1111-4111-8111-111111111111",
      avatar_display_url:
        "/api/storage/objects/11111111-1111-4111-8111-111111111111/download?exp=1&sig=x",
      job_title: "Front desk",
      department: "Reception",
      bio: "Bio",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [row] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ item: row }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const profiles = await apiListTeamProfiles();
    expect(profiles[0]?.jobTitle).toBe("Front desk");
    expect(profiles[0]?.providers).toEqual(["google"]);
    const updated = await apiUpdateTeamProfile("staff-1", {
      fullName: "Staff One",
      phone: "+201000000000",
      country: "Egypt",
      avatarUrl: row.avatar_url,
      jobTitle: "Front desk",
      department: "Reception",
      bio: "Bio",
    });
    expect(updated.avatarDisplayUrl).toContain("/download?");
  });

  it("hides the password field whenever Google confirmation is available", () => {
    expect(reauthPasswordFieldVisible(["google"])).toBe(false);
    expect(reauthPasswordFieldVisible(["credential"])).toBe(true);
    expect(reauthPasswordFieldVisible(["google", "credential"])).toBe(false);
    expect(reauthPasswordFieldVisible(undefined)).toBe(true);
    expect(usersPage).toContain("reauthPasswordFieldVisible(selfProviders)");
    // Delete, revoke, create-user, reset-password, disable/enable and
    // edit-profile email-change dialogs. The first five also hide the
    // field while Sudo Mode covers a non-admin target.
    expect(usersPage.match(/\{showReauthPassword &&/g)).toHaveLength(6);
    expect(usersPage).toContain('boundGoogleGrant("create_user")');
    expect(usersPage).toContain("boundGoogleGrant(statusAction, pendingStatusChange.userId)");
    // The delete form must not look like a login form to password
    // managers: no autofill of the actor's own email/password pair.
    expect(usersPage).toContain('name="delete-user-confirmation"');
    expect(usersPage).toContain('autoComplete="off"');
    expect(usersPage).toContain(
      "placeholder={pendingDelete.identifiers[0] ?? pendingDelete.label}",
    );
  });

  it("offers Google confirmation and profile editing in the dashboard", () => {
    expect(usersPage).toContain('dc("googleConfirm")');
    expect(usersPage).toContain("apiCompleteGoogleReauth");
    expect(usersPage).toContain('dc("teamProfiles")');
    expect(usersPage).toContain('dc("editProfile")');
    expect(usersPage).toContain("apiUploadStorageObject");
    expect(usersPage).toContain('profile.roles.includes("admin")');
    // Users is admin-only: hidden from staff/viewer nav.
    expect(adminLayout).toContain(
      'to: "/admin/users", key: "dash.users", icon: Users, group: "tools"',
    );
    expect(adminLayout).not.toContain(
      'to: "/admin/users", key: "dash.users", icon: Users, group: "tools", staff: true',
    );
  });
});

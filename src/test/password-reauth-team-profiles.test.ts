import { readFileSync } from "node:fs";
import { describe, expect, it, vi, afterEach } from "vitest";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import { apiListTeamProfiles, apiUpdateTeamProfile } from "@/lib/api/contracts";

const usersPage = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
const adminLayout = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
const overview = readFileSync("src/routes/_authenticated/admin.index.tsx", "utf8");

afterEach(() => vi.restoreAllMocks());

describe("password-only reauth and team profiles", () => {
  it("blocks retired provider confirmation routes at the proxy", () => {
    expect(isAllowedApiRoute("POST", "/api/reauth/google/start")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/google/complete")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/passkey/start")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/team-profiles")).toBe(true);
    expect(isAllowedApiRoute("PATCH", "/api/admin/users/user-1/profile")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/team-profiles")).toBe(false);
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

  it("always asks for the admin Siwa password, with no provider fallback", () => {
    for (const retired of [
      "reauthPasswordFieldVisible",
      "showReauthPassword",
      "boundGoogleGrant",
      "startGoogleReauth",
      "confirmWithPasskey",
      "sessionStorage",
      'dc("googleConfirm")',
      'dc("passkeyConfirm")',
      "SudoModeBanner",
      "UserManagementSudoProvider",
    ]) {
      expect(usersPage, retired).not.toContain(retired);
    }
    // Every sensitive operation mints its own bound grant and clears
    // the typed password after the attempt.
    for (const action of [
      "create_user",
      "revoke_role",
      "disable_user",
      "enable_user",
      "delete_user",
      "delete_admin_user",
      "reset_password",
      "change_email",
      "revoke_sessions",
    ]) {
      expect(usersPage, action).toContain(`"${action}"`);
    }
    expect(usersPage).toContain('id="create-reauth-password"');
    expect(usersPage).toContain('id="invite-reauth-password"');
    expect(usersPage).toContain('id="resend-reauth-password"');
    expect(usersPage).toContain('id="profile-email-reauth-password"');
    expect(usersPage).toContain('dc("passwordConfirmHint")');
    // Admin invite and resend confirm; bulk resend reports skipped admins.
    expect(usersPage).toContain("pendingResendInvite");
    expect(usersPage).toContain("skippedAdmin");
    expect(usersPage).toContain('dc("invitesSkippedAdmin")');
    // The delete form must not look like a login form to password managers.
    expect(usersPage).toContain('name="delete-user-confirmation"');
    expect(usersPage).toContain(
      "placeholder={pendingDelete.identifiers[0] ?? pendingDelete.label}",
    );
  });

  it("shows the Siwa password banner and the trash section at the bottom", () => {
    expect(usersPage).toContain("<SiwaPasswordBanner />");
    expect(overview).toContain("<SiwaPasswordBanner />");
    expect(usersPage).toContain("<TrashUsersSection />");
    expect(usersPage.indexOf("<TrashUsersSection />")).toBeGreaterThan(
      usersPage.indexOf('dc("guests")'),
    );
    expect(usersPage).toContain('dc("teamProfiles")');
    expect(usersPage).toContain('dc("editProfile")');
    expect(usersPage).toContain("apiUploadStorageObject");
    // Users is admin-only: hidden from staff/viewer nav.
    expect(adminLayout).toContain(
      'to: "/admin/users", key: "dash.users", icon: Users, group: "tools"',
    );
    expect(adminLayout).not.toContain(
      'to: "/admin/users", key: "dash.users", icon: Users, group: "tools", staff: true',
    );
  });

  it("keeps the role pill as a plain label with no trash icon", () => {
    const pill = usersPage.slice(
      usersPage.indexOf('<span key={profileRole} className="users-role-pill">'),
      usersPage.indexOf('dc("adminPermissions")'),
    );
    expect(pill).toContain("{dc(profileRole)}");
    expect(pill).not.toContain("Trash2");
    expect(pill).not.toContain("<button");
    // Role revocation stays available as an explicit text action, and
    // moving the user to Trash remains its own separate action.
    expect(usersPage).toContain('{dc("revoke")} {dc(profileRole)}');
    expect(usersPage).toContain('dc("moveUserToTrash")');
  });
});

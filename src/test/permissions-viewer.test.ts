import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { adminPageAccess, canSeeAdminNavItem } from "@/lib/admin-access";
import { parseApiMe } from "@/lib/api/contracts-core";
import { ApiError } from "@/lib/api/client";
import { deriveStaffRole } from "@/lib/backend/roles";
import { saveErrorInfo } from "@/lib/save-errors";
import { inviteSchema } from "@/lib/staff-rules";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const read = (path: string) => readFileSync(path, "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("viewer role derivation", () => {
  it("viewer reads the dashboard but cannot write and is not staff", () => {
    const role = deriveStaffRole(["viewer"]);
    expect(role.isDashboardUser).toBe(true);
    expect(role.isViewer).toBe(true);
    expect(role.isStaff).toBe(false);
    expect(role.isAdmin).toBe(false);
    expect(role.canWrite).toBe(false);
  });

  it("staff and admin can write; viewer alongside staff is not read-only", () => {
    expect(deriveStaffRole(["staff"]).canWrite).toBe(true);
    expect(deriveStaffRole(["admin"]).canWrite).toBe(true);
    const both = deriveStaffRole(["viewer", "staff"]);
    expect(both.canWrite).toBe(true);
    expect(both.isViewer).toBe(false);
    expect(deriveStaffRole([]).isDashboardUser).toBe(false);
  });

  it("parses viewer from /api/me and accepts viewer invitations", () => {
    const me = parseApiMe({
      user: { id: "u1", email: "v@siwa.test", emailVerified: true },
      roles: ["viewer"],
      providers: ["credential"],
      profile: null,
    });
    expect(me?.roles).toEqual(["viewer"]);
    expect(inviteSchema.parse({ email: "V@Siwa.test", role: "viewer" })).toEqual({
      email: "v@siwa.test",
      role: "viewer",
    });
  });
});

describe("staff forbidden pages and split Users surface", () => {
  it("shows team profiles but hides admin pages from staff and viewer nav", () => {
    for (const roles of [["staff"], ["viewer"]] as const) {
      expect(canSeeAdminNavItem("/admin/users", roles)).toBe(true);
      expect(canSeeAdminNavItem("/admin/rates", roles)).toBe(false);
      expect(canSeeAdminNavItem("/admin/audit", roles)).toBe(false);
      expect(canSeeAdminNavItem("/admin/reservations", roles)).toBe(true);
      expect(canSeeAdminNavItem("/admin/deposits", roles)).toBe(true);
      expect(canSeeAdminNavItem("/admin/support", roles)).toBe(true);
    }
    expect(canSeeAdminNavItem("/admin/users", ["admin"])).toBe(true);
  });

  it("answers direct links to admin pages with forbidden, not allowed", () => {
    expect(adminPageAccess("/admin/users", ["staff"])).toBe("allowed");
    expect(adminPageAccess("/admin/users/", ["viewer"])).toBe("allowed");
    expect(adminPageAccess("/admin/settings", ["viewer"])).toBe("forbidden");
    expect(adminPageAccess("/admin", ["viewer"])).toBe("allowed");
    expect(adminPageAccess("/admin/users", ["admin"])).toBe("allowed");
    expect(adminPageAccess("/admin", [])).toBe("no-dashboard-role");
  });

  it("renders a specific forbidden page naming the page and role", () => {
    const layout = read("src/routes/_authenticated/admin.tsx");
    expect(layout).toContain('dc("forbiddenTitle")');
    expect(layout).toContain('dc("forbiddenHint")');
    expect(layout).toContain('dc("backToOverview")');
    expect(layout).toContain('dc("readOnlyBanner")');
    expect(layout).not.toContain(
      'to: "/admin/users", key: "dash.users", icon: Users, group: "tools", staff: true',
    );
    expect(layout).toContain('to: "/admin/users", key: "dash.users", icon: Users, group: "tools"');
  });
});

describe("specific permission errors", () => {
  it("explains viewer, no-role, room-locked and profile refusals exactly", () => {
    expect(
      saveErrorInfo(new ApiError(403, "viewer_read_only", "viewer_read_only"), "en").message,
    ).toContain("Viewer role is read-only");
    expect(
      saveErrorInfo(
        new ApiError(403, "dashboard_access_required", "dashboard_access_required"),
        "en",
      ).message,
    ).toContain("no dashboard role");
    expect(
      saveErrorInfo(new ApiError(403, "customer_room_locked", "customer_room_locked"), "en")
        .message,
    ).toContain("cannot be changed by staff or admins");
    expect(
      saveErrorInfo(new ApiError(403, "profile_edit_forbidden", "profile_edit_forbidden"), "en")
        .message,
    ).toContain("only edit your own team profile");
    expect(
      saveErrorInfo(new ApiError(403, "viewer_read_only", "viewer_read_only"), "ar").message,
    ).toContain("للقراءة فقط");
  });
});

describe("viewer read-only surfaces", () => {
  it("gates mutation controls behind canWrite on operational pages", () => {
    for (const file of [
      "src/routes/_authenticated/admin.deposits.tsx",
      "src/routes/_authenticated/admin.messages.tsx",
      "src/routes/_authenticated/admin.support.tsx",
      "src/routes/_authenticated/admin.inventory.tsx",
      "src/routes/_authenticated/admin.reservations.tsx",
    ]) {
      expect(read(file), file).toContain("canWrite");
    }
    expect(read("src/components/SupportChatThread.tsx")).toContain("readOnly");
    expect(read("src/lib/booking/db.ts")).toContain('"viewer_read_only"');
  });

  it("backend enforces viewer read-only and the migration stores the role", () => {
    const identity = read("backend/src/identity.ts");
    expect(identity).toContain('"viewer_read_only"');
    expect(identity).toContain("requireDashboardRead");
    const migration = read("backend/migrations/0029_viewer_role.sql");
    expect(migration).toContain("'admin', 'staff', 'viewer'");
    expect(read("backend/src/routes/admin-crud.ts")).toContain(
      'app.get("/api/admin/team-profiles"',
    );
  });

  it("offers viewer in create and invite role selects", () => {
    const users = read("src/routes/_authenticated/admin.users.tsx");
    expect(users.match(/option value="viewer"/g)).toHaveLength(2);
    expect(users).toContain('dc("viewerPermissions")');
  });
});

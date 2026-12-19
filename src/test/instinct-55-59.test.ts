import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adminPageAccess, canSeeAdminNavItem } from "@/lib/admin-access";
import { ApiError } from "@/lib/api/client";
import { loadErrorKind, loadErrorMessage } from "@/lib/load-errors";
import { loadTupleCopy } from "@/lib/tuple-copy";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  shouldNotify,
  visibleNotifications,
} from "@/lib/admin-notifications";

const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct #55 missing-translation marker is explained", () => {
  it("labels missing languages with text, tooltip and aria-label, never a bare !", () => {
    const ui = read("src/components/admin/AdminUI.tsx");
    expect(ui).toContain('d("translationMissing")');
    expect(ui).toContain('title={missing.includes(l.code) ? d("translationMissingHint")');
    expect(ui).toContain("translationMissingHint");
    expect(ui).not.toContain(">!</");
    expect(read("src/lib/tuple-copy/ar.ts")).toContain(
      'translationMissingHint: "الترجمة ناقصة. اضغط للتعديل."',
    );
  });
});

describe("Instinct #56 forbidden pages are explicit, never blank", () => {
  it("staff and viewer get forbidden for every admin-only page, allowed for operations", () => {
    for (const roles of [["staff"], ["viewer"]] as const) {
      for (const path of [
        "/admin/rates",
        "/admin/rooms",
        "/admin/gallery",
        "/admin/settings",
        "/admin/emails",
        "/admin/integrations",
        "/admin/audit",
      ]) {
        expect(adminPageAccess(path, roles), `${roles} ${path}`).toBe("forbidden");
        expect(canSeeAdminNavItem(path, roles), `${roles} nav ${path}`).toBe(false);
      }
      for (const path of ["/admin", "/admin/reservations", "/admin/deposits", "/admin/support"]) {
        expect(adminPageAccess(path, roles), `${roles} ${path}`).toBe("allowed");
      }
    }
    expect(adminPageAccess("/admin/users", ["admin"])).toBe("allowed");
  });

  it("renders a named forbidden page with a way back instead of the outlet", () => {
    const shell = read("src/routes/_authenticated/admin.tsx");
    expect(shell).toContain('adminPageAccess(pathname, roles) === "forbidden"');
    expect(shell).toContain('dc("forbiddenTitle")');
    expect(shell).toContain('dc("forbiddenHint")');
    expect(shell).toContain('dc("backToOverview")');
  });
});

describe("Instinct #56 notifications never route to forbidden pages", () => {
  it("staff/viewer get no notification for admin-only resources", () => {
    const event = {
      id: "1",
      resource: "rate_plans",
      action: "updated",
      subjectId: null,
      at: new Date().toISOString(),
    };
    for (const roles of [["staff"], ["viewer"]] as const) {
      expect(
        shouldNotify(event, DEFAULT_NOTIFICATION_PREFERENCES, new Set(), Date.now(), roles),
      ).toBeNull();
    }
    expect(
      shouldNotify(event, DEFAULT_NOTIFICATION_PREFERENCES, new Set(), Date.now(), ["admin"]),
    ).not.toBeNull();
    const stored = [
      { ...event, category: "website" as const, read: false },
      { ...event, id: "2", resource: "reservations", category: "bookings" as const, read: false },
    ];
    expect(visibleNotifications(stored, ["staff"]).map((n) => n.id)).toEqual(["2"]);
  });

  it("overview readiness rows link only for admin", () => {
    expect(read("src/routes/_authenticated/admin.index.tsx")).toContain("role.isAdmin ? (");
  });
});

describe("Instinct #57 load failures name their exact cause", () => {
  it("classifies permission, session, conflict and connection separately", () => {
    expect(loadErrorKind(new ApiError(403, "x", "admin_required"))).toBe("permission");
    expect(loadErrorKind(new ApiError(403, "x", "viewer_read_only"))).toBe("permission");
    expect(loadErrorKind(new Error("dashboard_access_required"))).toBe("permission");
    expect(loadErrorKind(new ApiError(401, "x", "unauthenticated"))).toBe("session");
    expect(loadErrorKind(new ApiError(409, "x", "conflict_unique"))).toBe("conflict");
    expect(loadErrorKind(new ApiError(503, "x"))).toBe("connection");
    expect(loadErrorKind(new TypeError("Failed to fetch"))).toBe("connection");
    expect(loadErrorKind(new Error("independent_api_disabled"))).toBe("connection");
    expect(loadErrorKind(new Error("something else"))).toBe("generic");
  });

  it("gives a different Arabic message per cause, matching the board fix", async () => {
    await loadTupleCopy("ar");
    const permission = loadErrorMessage("ar", new ApiError(403, "x", "admin_required"));
    const conflict = loadErrorMessage("ar", new ApiError(409, "x"));
    const connection = loadErrorMessage("ar", new TypeError("Failed to fetch"));
    expect(permission).toContain("مش من صلاحياتك");
    expect(conflict).toContain("تعارض");
    expect(conflict).toContain("حدّث الصفحة");
    expect(connection).toContain("الاتصال اتقطع");
    expect(new Set([permission, conflict, connection]).size).toBe(3);
  });

  it("threads the real error into every dashboard load gate", () => {
    expect(read("src/components/admin/AdminUI.tsx")).toContain("loadErrorMessage(lang, error)");
    expect(read("src/routes/_authenticated/admin.tsx")).toContain("error={loadFailure}");
    for (const page of [
      "admin.audit",
      "admin.emails",
      "admin.messages",
      "admin.support",
      "admin.users",
    ]) {
      expect(read(`src/routes/_authenticated/${page}.tsx`), page).toContain("error={");
    }
    // Contexts keep the original error object, not just its message.
    expect(read("src/lib/booking/db.ts")).toContain("setError(e);");
    expect(read("src/lib/store-context.tsx")).toContain("setError(e);");
  });
});

describe("Instinct #58 Users administration is split from team profiles", () => {
  it("staff/viewer nav says Team profiles, admin nav says Users & permissions", () => {
    const shell = read("src/routes/_authenticated/admin.tsx");
    expect(shell).toContain("NAV.filter((n) => canSeeAdminNavItem(n.to, roles))");
    expect(shell).toContain('n.to === "/admin/users" && !isAdmin ? dc("teamProfiles")');
    expect(canSeeAdminNavItem("/admin/users", ["staff"])).toBe(true);
    expect(adminPageAccess("/admin/users", ["viewer"])).toBe("allowed");
    const users = read("src/routes/_authenticated/admin.users.tsx");
    expect(users).toContain('dc(role.isAdmin ? "users" : "teamProfiles")');
    expect(users).toContain("role.isAdmin || (role.canWrite && profile.id === role.userId)");
    // Invitations, creation and guests stay admin-only inside the page.
    expect(users).toContain("enabled: role.isDashboardUser");
    expect(users).toContain("role.isAdmin ? apiListUsers()");
    expect(users).toContain("role.isAdmin ? apiListInvitations()");
  });

  it("backend directory is dashboard-read with sign-in state redacted", () => {
    const crud = read("backend/src/routes/admin-crud.ts");
    const start = crud.indexOf('app.get("/api/admin/team-profiles"');
    expect(start).toBeGreaterThan(-1);
    const segment = crud.slice(start, start + 2400);
    expect(segment).toContain("requireDashboardRead");
    expect(segment).toContain("providers: privileged ? row.providers : []");
    expect(segment).toContain("credential_kind: privileged ? row.credential_kind : null");
  });
});

describe("Instinct #59 viewer role is read-only end to end", () => {
  it("every admin mutation route is behind requireStaff or requireAdmin", () => {
    const files = [
      "backend/src/routes/admin.ts",
      "backend/src/routes/admin-crud.ts",
      "backend/src/routes/booking.ts",
      "backend/src/routes/ops.ts",
      "backend/src/routes/storage.ts",
      "backend/src/routes/support-chat.ts",
      "backend/src/routes/team-credentials.ts",
    ];
    for (const file of files) {
      const src = read(file);
      const routes = [
        ...src.matchAll(/app\.(post|put|patch|delete)\(\s*["`](\/api\/admin[^"`]*)/g),
      ];
      for (const route of routes) {
        const segment = src.slice(route.index, route.index + 1200);
        const guarded =
          segment.includes("requireStaff") ||
          segment.includes("requireAdmin") ||
          // Generic CRUD resources guard through guard()/readGuard().
          segment.includes("await guard(");
        expect(guarded, `${file} ${route[1]} ${route[2]}`).toBe(true);
      }
    }
  });

  it("viewer reads are redacted and self profile edit is refused", () => {
    const admin = read("backend/src/routes/admin.ts");
    expect(admin).toContain('guest_email: ""');
    expect(admin).toContain("tab_payment_link_url: null");
    expect(read("backend/src/routes/admin-crud.ts")).toContain('guest_phone: ""');
    expect(read("backend/src/routes/account.ts")).toContain('deny(reply, 403, "viewer_read_only")');
  });

  it("viewer writes are refused with the specific viewer_read_only code", () => {
    const identity = read("backend/src/identity.ts");
    expect(identity).toContain('isViewerOnly(identity.roles) ? "viewer_read_only"');
    expect(identity).toContain("canWriteDashboard");
    expect(read("backend/migrations/0029_viewer_role.sql")).toContain("viewer");
  });
});

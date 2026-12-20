import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(`src/${path}`, "utf8");

describe("deep premium admin redesign", () => {
  it("uses command heroes, KPI summaries and workspaces instead of plain stacked forms", () => {
    const users = read("routes/_authenticated/admin.users.tsx");
    const emails = read("routes/_authenticated/admin.emails.tsx");
    const integrations = read("routes/_authenticated/admin.integrations.tsx");
    const audit = read("routes/_authenticated/admin.audit.tsx");
    for (const page of [users, emails, integrations, audit]) {
      expect(page).toContain("premium-hero");
      expect(page).toContain("premium-eyebrow");
    }
    expect(users).toContain("premium-kpis");
    expect(users).toContain("premium-toolbar");
    expect(users).toContain("premium-table-wrap");
    expect(emails).toContain("premium-email-layout");
    expect(emails).toContain("premium-switch-grid");
    expect(emails).toContain("email-delivery-card");
    expect(integrations).toContain("integration-health");
    expect(integrations).toContain("integration-card");
    expect(audit).toContain("audit-timeline");
    expect(audit).toContain("audit-event");
  });

  it("keeps team profiles compact with concise access and tidy actions", () => {
    const users = read("routes/_authenticated/admin.users.tsx");
    const css = read("admin.css");
    const arabic = read("lib/tuple-copy/ar.ts");
    expect(users).toContain("team-profiles-table");
    expect(users).toContain("team-profile-actions");
    expect(users).not.toContain("min-w-[980px]");
    expect(css).toContain(".team-profile-actions {");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(css).toContain(
      ".team-profiles-table {\n  width: 100%;\n  min-width: 0;\n  table-layout: fixed;\n}",
    );
    expect(css).not.toContain(".team-profiles-table {\n  min-width: 54rem;\n}");
    expect(css).toContain(".team-profile-actions-cell {\n  width: 30%;\n  min-width: 0;\n}");
    expect(arabic).toContain('adminPermissions: "كل الداشبورد والإعدادات"');
    expect(arabic).toContain('viewerPermissions: "قراءة فقط"');
  });

  it("keeps registered guests aligned with the compact team profile rows", () => {
    const users = read("routes/_authenticated/admin.users.tsx");
    const css = read("admin.css");
    expect(users).toContain("registered-guests-table");
    expect(users).toContain("registered-guest-history-pill");
    expect(users).toContain("registered-guest-actions");
    expect(users).not.toContain("min-w-[760px]");
    expect(css).toContain(".registered-guests-table {");
    expect(css).toContain(".registered-guest-actions .registered-guest-invite {");
  });

  it("keeps sidebar searchable and footer outside the scrolling nav", () => {
    const shell = read("routes/_authenticated/admin.tsx");
    expect(shell).toContain("visibleNav");
    expect(shell).toContain("navSearch");
    expect(shell).toContain("admin-scroll min-h-0 flex-1");
    expect(shell).toContain("admin-sidebar-footer relative z-10 m-3 mt-1 shrink-0");
  });

  it("gives modals, notifications and toasts one premium surface language", () => {
    expect(read("components/ui/dialog.tsx")).toContain("premium-dialog");
    expect(read("components/admin/AdminUI.tsx")).toContain("premium-admin-modal");
    expect(read("components/admin/AdminNotifications.tsx")).toContain(
      "premium-notifications-panel",
    );
    expect(read("components/ui/sonner.tsx")).toContain("premium-toast");
    const css = read("admin.css");
    expect(css).toContain(".premium-workspace");
    expect(css).toContain('.premium-switch-grid input[type="checkbox"]:checked');
    expect(css).toContain(".audit-timeline::before");
    expect(css).toContain(".integration-health");
  });
});

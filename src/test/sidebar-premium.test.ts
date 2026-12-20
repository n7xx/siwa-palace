import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
const css = readFileSync("src/admin.css", "utf8");

describe("premium dashboard sidebar", () => {
  it("renders a premium brand, grouped icon navigation, user card and actions", () => {
    expect(admin).toContain("admin-sidebar-brand");
    expect(admin).toContain("admin-sidebar-logo");
    expect(admin).toContain("admin-sidebar-workspace");
    expect(admin).toContain("admin-sidebar-group-label");
    expect(admin).toContain("admin-nav-icon");
    expect(admin).toContain("admin-sidebar-footer");
    expect(admin).toContain("admin-sidebar-user");
    expect(admin).toContain("admin-sidebar-role");
    expect(admin).toContain("admin-sidebar-action");
    expect(admin).toContain("admin-sidebar-signout");
  });

  it("keeps hover, focus and the active page unmistakably distinct", () => {
    expect(css).toContain(".admin-nav-link:hover");
    expect(css).toContain(".admin-nav-link:focus-visible");
    expect(css).toContain('.admin-nav-link[data-status="active"]');
    expect(css).toMatch(/background: linear-gradient\(\s*135deg,\s*var\(--primary\),/);
    expect(css).toContain("color: var(--primary-foreground)");
    expect(css).toContain(".admin-nav-link:hover .admin-nav-icon");
    expect(css).toMatch(/background: linear-gradient\(\s*145deg,\s*var\(--copper\),/);
  });

  it("uses the same premium treatment for collapsed and mobile navigation", () => {
    expect(admin).toContain('collapsed ? "w-[5.5rem]" : "w-72"');
    expect(admin).toContain("admin-mobile-nav");
    expect(admin).toContain("admin-mobile-nav-link");
    expect(css).toContain('.admin-mobile-nav-link[data-status="active"]');
    expect(css).toContain(".admin-nav-badge");
    expect(admin).toContain(
      "<NavBadge count={notificationCounts[n.to] ?? 0} collapsed={collapsed} />",
    );
  });

  it("preserves RTL-safe layout and reduced-motion behavior", () => {
    expect(css).toContain('[dir="rtl"] .admin-sidebar');
    expect(css).toContain("border-inline-end");
    expect(css).toContain("inset-inline-start: -12px");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});

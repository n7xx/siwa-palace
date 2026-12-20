import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

const pages = [
  "admin.index.tsx",
  "admin.reservations.tsx",
  "admin.deposits.tsx",
  "admin.inventory.tsx",
  "admin.closures.tsx",
  "admin.messages.tsx",
  "admin.gallery.tsx",
  "admin.settings.tsx",
  "admin.users.tsx",
  "admin.emails.tsx",
  "admin.integrations.tsx",
] as const;

describe("premium dashboard design system", () => {
  it("gives every requested dashboard page the shared premium header path", () => {
    for (const page of pages) {
      const source = read(`src/routes/_authenticated/${page}`);
      if (page === "admin.closures.tsx") {
        expect(source).toContain('<InventoryPage mode="closures" />');
      } else {
        expect(
          source.includes("<PageHeader") ||
            source.includes("premium-hero") ||
            source.includes("bg-gradient-to-br from-copper/20 via-") ||
            // Deep flat premium pages: hierarchy from spacing, typography
            // and hairline borders, with no obvious shadows.
            source.includes("border-b border-border pb-6"),
          page,
        ).toBe(true);
      }
    }
  });

  it("keeps premium surfaces, controls and focus states in shared admin code", () => {
    const dashboardUi = read("src/components/admin/DashboardUI.tsx");
    const adminUi = read("src/components/admin/AdminUI.tsx");
    const adminCss = read("src/admin.css");

    expect(dashboardUi).toContain('data-premium-page-header="true"');
    expect(dashboardUi).toContain("rounded-[1.75rem]");
    expect(dashboardUi).not.toContain("hover:-translate-y");
    expect(dashboardUi).not.toContain("shadow-[");
    expect(adminUi).toContain("rounded-2xl border border-input");
    expect(adminUi).toContain("rounded-full bg-gradient-to-br from-primary to-copper");
    expect(adminCss).toContain("border-radius: 28px");
    expect(adminCss).toContain("@layer components");
    expect(adminCss).toContain("min-height: 2.75rem");
    expect(adminCss).toContain("outline: 2px solid var(--copper)");
  });

  it("does not leave the old plain page shells on the requested pages", () => {
    for (const page of pages) {
      const source = read(`src/routes/_authenticated/${page}`);
      expect(source, page).not.toContain('className="font-display text-3xl font-semibold"');
      expect(source, page).not.toContain("rounded-md border border-dashed");
      expect(source, page).not.toContain("rounded-lg border border-border bg-card");
    }
  });
});

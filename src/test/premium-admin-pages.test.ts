import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("premium users, emails, integrations and audit pages", () => {
  it.each(["users", "emails", "integrations", "audit"])(
    "%s uses a command hero instead of a plain title card",
    (page) => {
      const source = read(`src/routes/_authenticated/admin.${page}.tsx`);
      expect(source).toContain("premium-hero");
      expect(source).toContain("premium-eyebrow");
      expect(source).toContain("font-extrabold tracking-tight");
      expect(source).toContain("premium-panel");
    },
  );

  it("shared admin controls and cards are premium", () => {
    const ui = read("src/components/admin/AdminUI.tsx");
    expect(ui).toContain("rounded-2xl");
    expect(ui).toContain("rounded-full");
    expect(ui).toContain("focus:ring-copper/15");
    const css = read("src/admin.css");
    expect(css).toContain(".premium-hero");
    expect(css).toContain(".premium-kpi");
    expect(css).toContain(".premium-toolbar");
    expect(css).toContain("border-radius: 16px");
  });

  it("integrations render as health cards with a clear connected state", () => {
    const source = read("src/routes/_authenticated/admin.integrations.tsx");
    expect(source).toContain("integration-health");
    expect(source).toContain("integration-card");
    expect(source).toContain("border-emerald-600 bg-emerald-100 text-emerald-900");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("premium users, emails, integrations and audit pages", () => {
  it.each(["users", "emails", "integrations", "audit"])(
    "%s uses the premium gradient header and rounded panels",
    (page) => {
      const source = read(`src/routes/_authenticated/admin.${page}.tsx`);
      expect(source).toContain("rounded-[1.75rem]");
      expect(source).toContain("from-copper/20 via-card to-secondary/60");
      expect(source).toContain("font-extrabold tracking-tight");
      expect(source).toContain("rounded-[1.5rem]");
    },
  );

  it("shared admin controls and cards are premium", () => {
    const ui = read("src/components/admin/AdminUI.tsx");
    expect(ui).toContain("rounded-2xl");
    expect(ui).toContain("rounded-full");
    expect(ui).toContain("focus:ring-copper/15");
    const css = read("src/admin.css");
    expect(css).toContain("border-radius: 1.75rem");
    expect(css).toContain("border-radius: 16px");
  });

  it("integrations render as premium cards with a clear connected state", () => {
    const source = read("src/routes/_authenticated/admin.integrations.tsx");
    expect(source).toContain("grid gap-4 sm:grid-cols-2");
    expect(source).toContain("border-emerald-600 bg-emerald-100 text-emerald-900");
  });
});

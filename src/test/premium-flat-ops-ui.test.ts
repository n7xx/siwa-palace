import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pages = {
  overview: readFileSync("src/routes/_authenticated/admin.index.tsx", "utf8"),
  reservations: readFileSync("src/routes/_authenticated/admin.reservations.tsx", "utf8"),
  deposits: readFileSync("src/routes/_authenticated/admin.deposits.tsx", "utf8"),
};

/**
 * Deep premium ops pages (overview, reservations, deposits): hierarchy from
 * layout, spacing and typography with subtle borders only. No obvious
 * shadows and no gradients in the route files themselves; shared shadowed
 * primitives (PageHeader/StatCard/Panel/Initials/EmptyState) stay unused.
 */
describe("flat premium overview, reservations and deposits", () => {
  it.each(Object.entries(pages))("%s has no shadow or gradient utilities", (_name, page) => {
    expect(page).not.toMatch(/shadow-(sm|md|lg|xl|inner|\[)/);
    expect(page).not.toContain("bg-gradient");
    expect(page).not.toContain("admin-card");
  });

  it.each(Object.entries(pages))(
    "%s does not import the shadowed shared primitives",
    (_name, page) => {
      for (const primitive of ["PageHeader", "StatCard", "<Panel", "EmptyState", "<Initials"]) {
        expect(page).not.toContain(primitive);
      }
    },
  );

  it("uses hairline-divided KPI strips and flat bordered surfaces", () => {
    for (const page of Object.values(pages)) {
      expect(page).toContain("gap-px overflow-hidden rounded-2xl border border-border bg-border");
      expect(page).toContain("border-b border-border pb-6");
      expect(page).toContain("ltr:tracking-[0.14em]");
    }
    expect(pages.reservations).toContain("divide-y divide-border");
    expect(pages.deposits).toContain('role="progressbar"');
  });

  it("keeps overview charts flat with a border-only tooltip", () => {
    expect(pages.overview).toContain('boxShadow: "none"');
    expect(pages.overview).toContain('fill="var(--muted)"');
    expect(pages.overview).not.toContain('fill="var(--accent)"');
  });

  it("flattens shared button and input shadows inside reservations", () => {
    expect(pages.reservations).toContain(
      'const flatInputCls = inputCls + " rounded-xl shadow-none!"',
    );
    expect(pages.reservations).toContain("shadow-none! hover:translate-y-0!");
  });
});

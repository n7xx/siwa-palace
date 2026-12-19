import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const overview = readFileSync(
  join(process.cwd(), "src/routes/_authenticated/admin.index.tsx"),
  "utf8",
);

/** Class tokens of the chart wrapper div carrying the given aria-label key. */
function chartWrapperClasses(labelKey: string): string[] {
  const match = overview.match(
    new RegExp(`className="([^"]*)"\\s+role="img"\\s+aria-label=\\{dc\\("${labelKey}"\\)\\}`),
  );
  expect(match, `chart wrapper for ${labelKey}`).not.toBeNull();
  return match![1]!.split(/\s+/);
}

describe("dashboard overview charts on a 390px viewport (Instinct #60)", () => {
  it("keeps both chart containers at width 100% with no fixed pixel width", () => {
    const containers = overview.match(/<ResponsiveContainer[^>]*>/g) ?? [];
    expect(containers).toHaveLength(2);
    for (const container of containers) {
      expect(container).toContain('width="100%"');
      expect(container).toContain("minWidth={0}");
      expect(container).not.toMatch(/width=\{\d+\}/);
    }
  });

  it("forecast chart shrinks to its panel and is shorter on mobile", () => {
    const classes = chartWrapperClasses("forecast");
    // w-full + min-w-0 + max-w-full + overflow-hidden: the Recharts SVG can
    // never push the panel past the viewport, even inside a grid column.
    expect(classes).toEqual(
      expect.arrayContaining(["w-full", "min-w-0", "max-w-full", "overflow-hidden"]),
    );
    expect(classes).toContain("h-48");
    expect(classes).toContain("sm:h-64");
    expect(classes.some((c) => /^w-\[\d+px\]$/.test(c))).toBe(false);
  });

  it("bookings-per-day chart shrinks to its panel and is shorter on mobile", () => {
    const classes = chartWrapperClasses("createdPerDay");
    expect(classes).toEqual(
      expect.arrayContaining(["w-full", "min-w-0", "max-w-full", "overflow-hidden"]),
    );
    expect(classes).toContain("h-36");
    expect(classes).toContain("sm:h-44");
    expect(classes.some((c) => /^w-\[\d+px\]$/.test(c))).toBe(false);
  });

  it("grid ancestors of both charts can shrink below content width", () => {
    // Grid items default to min-width:auto, which let the chart SVG widen
    // the whole overview past a 390px viewport.
    expect(overview).toContain('className="min-w-0 max-w-full space-y-6"');
    expect(overview).toContain('className="grid min-w-0 max-w-full gap-6 xl:grid-cols-3"');
    expect(overview).toContain('className="min-w-0 max-w-full xl:col-span-2"');
    expect(overview).toContain('className="mt-6 grid min-w-0 max-w-full gap-6 xl:grid-cols-2"');
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rates = readFileSync("src/routes/_authenticated/admin.rates.tsx", "utf8");

describe("rates and policies premium UI", () => {
  it("uses premium panels, compact deposit rows and clear search filters", () => {
    expect(rates).toContain("premiumPanel");
    expect(rates).toContain("BadgePercent");
    expect(rates).toContain("sm:grid-cols-[minmax(12rem,1fr)_9.5rem_minmax(15rem,1.2fr)]");
    expect(rates).toContain("has-[:checked]:bg-copper/15");
    expect(rates).toContain('bc("bk.rate.roomDeposit")} %');
  });

  it("renders premium plan cards, empty state, settings and buttons", () => {
    expect(rates).toContain("hover:-translate-y-0.5");
    expect(rates).toContain("SearchX");
    expect(rates).toContain('dc("noRatePlansMatch")');
    expect(rates).toContain("Settings2");
    expect(rates).toContain("premiumPrimary");
    expect(rates).toContain("premiumOutline");
    expect(rates).toContain("border-emerald-500/40");
  });
});

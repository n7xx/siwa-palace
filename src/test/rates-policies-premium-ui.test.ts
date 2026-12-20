import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rates = readFileSync("src/routes/_authenticated/admin.rates.tsx", "utf8");

describe("rates and policies premium UI", () => {
  it("is flat premium: subtle borders and type hierarchy, no obvious shadows", () => {
    expect(rates).not.toContain("shadow-");
    expect(rates).not.toContain("hover:-translate-y");
    expect(rates).toContain("premiumPanel");
    expect(rates).toContain("premiumEyebrow");
    expect(rates).toContain("premiumTile");
    expect(rates).toContain("has-[:checked]:bg-copper/10");
  });

  it("renders deposit as per-category cards with meter and computed example", () => {
    expect(rates).toContain("BadgePercent");
    expect(rates).toContain("md:grid-cols-2 xl:grid-cols-3");
    expect(rates).toContain('bc("bk.rate.roomDeposit")} %');
    expect(rates).toContain("roomsInCategory(c.id)");
    expect(rates).toContain("Math.min(100, Math.max(0, pct))");
    expect(rates).toContain("examplePlan ? planHeadlineMinor(examplePlan) : 10000");
  });

  it("renders rate plans as price-led cards with policy tiles and seasonal rows", () => {
    expect(rates).toContain('aria-labelledby="rate-plans-title"');
    expect(rates).toContain("xl:grid-cols-2");
    expect(rates).toContain("text-[2rem] font-extrabold leading-none tabular-nums");
    expect(rates).toContain('bc("adm.rates.payment")');
    expect(rates).toContain('bc("adm.rates.cancellation")');
    expect(rates).toContain("border-emerald-500/40");
    expect(rates).toContain("SearchX");
    expect(rates).toContain('dc("noRatePlansMatch")');
  });

  it("groups settings and the plan editor into bordered form sections", () => {
    expect(rates).toContain("Settings2");
    expect(rates).toContain("lg:grid-cols-3");
    expect(rates).toContain("premiumSection");
    expect(rates).toContain("premiumToggle");
    expect(rates).toContain("premiumPrimary");
    expect(rates).toContain("premiumOutline");
    expect(rates).not.toContain("inputCls");
  });
});

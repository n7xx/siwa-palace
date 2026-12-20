import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/routes/_authenticated/admin.reservations.tsx", "utf8");
const card = page.slice(page.indexOf("const compactUsd"), page.indexOf("{pendingListStatus &&"));

describe("simplified booking card", () => {
  it("keeps only guest, dates, room, status, total and balance prominent", () => {
    expect(card).toContain('aria-label={bc("adm.res.guest")}');
    expect(card).toContain('aria-label={bc("adm.res.dates")}');
    expect(card).toContain('aria-label={bc("bk.review.room")}');
    expect(card).toContain('aria-label={bc("adm.res.filterStatus")}');
    expect(card).toContain('aria-label={bc("adm.res.total")}');
    expect(card.indexOf("<details")).toBeGreaterThan(card.indexOf('bc("bk.review.balance")'));
  });

  it("collapses secondary details and uses compact USD amounts", () => {
    expect(card).toContain("<details");
    expect(card).toContain('bc("adm.res.detail")');
    expect(card.indexOf("r.guest.email")).toBeGreaterThan(card.indexOf("<details"));
    expect(card.indexOf('bc("adm.res.paid")')).toBeGreaterThan(card.indexOf("<details"));
    expect(card).toContain("`USD ${new Intl.NumberFormat");
    expect(card).not.toContain("price(r.price.totalMinor)");
    expect(card).not.toContain("price(balanceMinor)");
  });

  it("stays responsive and high contrast in RTL and on mobile", () => {
    expect(card).toContain("sm:grid-cols-2");
    expect(card).toContain("xl:grid-cols-");
    expect(card).toContain("text-foreground");
    expect(card).toContain("rtl:rotate-180");
    expect(card).not.toContain("min-w-[980px]");
  });
});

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

  it("presents details as a quiet disclosure and nights/guests as flat icon chips", () => {
    const summary = card.slice(card.indexOf("<summary"), card.indexOf("</summary>"));
    expect(summary).toContain('data-booking-chip="details"');
    expect(summary).toContain("text-muted-foreground");
    expect(summary).not.toContain("bg-secondary/70");
    expect(summary).toContain("<ListChecks");
    expect(summary).toContain("<ChevronDown");
    expect(summary).not.toContain("underline");
    expect(card).toContain('data-booking-chip="nights"');
    expect(card).toContain("<Moon");
    expect(card).toContain('data-booking-chip="guests"');
    expect(card).toContain("<Users");
    expect(page).toContain("bookingMetaChipCls");
  });

  it("colors booking status chips by meaning with high contrast", () => {
    expect(card).toContain('data-booking-chip="status"');
    expect(card).toContain("data-status={r.status}");
    expect(page).toContain('status === "confirmed"');
    expect(page).toContain("bg-emerald-500/15 text-emerald-800");
    expect(page).toContain("dark:text-emerald-200");
    expect(page).toContain('backgroundColor: "#dcfce7"');
    expect(page).toContain('borderColor: "#16a34a"');
    expect(page).toContain('color: "#14532d"');
    expect(card).toContain("style={statusChip.style}");
    expect(page).toContain('status === "pending"');
    expect(page).toContain("bg-amber-500/15 text-amber-900");
    expect(page).toContain('status === "cancelled"');
    expect(page).toContain("bg-rose-500/12 text-rose-800");
    expect(page).toContain("bg-secondary text-secondary-foreground");
  });

  it("stays responsive and high contrast in RTL and on mobile", () => {
    expect(card).toContain("sm:grid-cols-2");
    expect(card).toContain("xl:grid-cols-");
    expect(card).toContain("text-foreground");
    expect(card).toContain("rtl:rotate-180");
    expect(card).not.toContain("min-w-[980px]");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatDate } from "@/lib/currency";
import { formatMinor } from "@/lib/booking/copy";
import { formatNumber, intlLocale } from "@/lib/locales";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("rates settings reservations RTL UI", () => {
  it("uses Western digits with Arabic labels for dashboard numbers and dates", () => {
    expect(intlLocale("ar")).toBe("ar-EG-u-nu-latn");
    expect(formatNumber("ar", 1254)).toContain("1,254");
    expect(formatMinor(125400, "ar", "EGP")).toContain("1,254.00");
    expect(formatDate("2027-06-10", "ar")).toContain("10");
    expect(formatDate("2027-06-10", "ar")).toContain("2027");
  });

  it("keeps reservation filters in one clean scrollable row", () => {
    const ui = read("src/components/admin/DashboardUI.tsx");
    expect(ui).toContain("flex w-fit max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto");
    expect(ui).toContain("[scrollbar-width:none]");
    expect(ui).not.toContain("flex flex-wrap gap-1.5");
    expect(ui).toContain("formatNumber(lang, o.count)");
    expect(ui).toContain("inline-flex h-5 min-w-5 items-center justify-center rounded-full");
    expect(ui).toContain("text-[11.5px] font-extrabold leading-none tabular-nums");
    expect(ui).toContain("aria-label={");
    expect(ui).toContain("`${o.label}: ${formatNumber(lang, o.count)}`");
    const reservations = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(reservations).not.toContain("min-w-[980px]");
    expect(reservations).toContain(
      "flex flex-col gap-4 border-b border-border px-5 py-5 sm:px-6 xl:flex-row xl:items-center xl:justify-between",
    );
    expect(reservations).toContain("relative block w-full max-w-md shrink-0");
    expect(reservations).toContain("reservation-row group");
    expect(reservations).toContain('dir="ltr" className="font-mono tabular-nums"');
    expect(reservations).toContain("rtl:rotate-180");
  });

  it("keeps rates and settings fields compact and direction-safe", () => {
    const rates = read("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain("premiumPanel");
    expect(rates).toContain('dir="ltr"');
    expect(rates).toContain('{ui("Save")}');
    expect(rates).not.toContain('bc("adm.rates.saved").replace');
    expect(rates).toContain('dc("searchRatePlans")');
    expect(rates).toContain('dc("showTestData")');
    expect(rates).toContain("showArchived || !plan.archived");
    expect(rates).toContain("visibleCategories.map");
    expect(rates).toContain("visiblePlans.map");
    expect(rates).toContain("<MoreHorizontal");
    expect(rates).toContain("<SubTabs");
    expect(rates).toContain('useSubTab<"plans" | "deposit" | "tax" | "cancellation">("plans")');
    expect(rates).toContain('tab === "plans"');
    expect(rates).toContain('tab === "deposit"');
    expect(rates).toContain('tab === "tax"');
    expect(rates).toContain('tab === "cancellation"');
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).toContain(
      'className="mx-auto w-full max-w-5xl space-y-5 pb-32 [&>section]:scroll-mb-36"',
    );
    expect(settings).toContain('className="size-5 shrink-0 accent-primary"');
    expect(settings).not.toContain("rounded-md border border-border bg-card p-5");
  });
});

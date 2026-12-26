import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { formatMoney } from "@/lib/currency";
import { formatMinor } from "@/lib/booking/copy";
import { validateRatePriceInput, validateSeasonalDates } from "@/lib/rate-price-validation";
import { auditDetailLines } from "@/lib/audit-logs";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { dashboardCopyFor } from "@/lib/dashboard-copy";
import { guestCopyFor } from "@/lib/guest-copy";
import { interfaceCopy } from "@/lib/interface-copy";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct live-public fixes (#78, #83, #86, #89, #52, #91)", () => {
  it("#78 /rooms keeps one primary Request a stay plus distinct contextual room links", () => {
    const rooms = source("src/routes/rooms.index.tsx");
    // No primary Request a stay in the page body: header owns the
    // primary, the closing link is quiet and the footer banner is
    // off. The one hospitality button left is each preference card's
    // distinct View photos action.
    expect(rooms.match(/variant="hospitality"/g)).toHaveLength(1);
    expect(rooms).not.toMatch(/variant="hospitality"[^>]*>\s*<Link to="\/book"/);
    expect(rooms).toContain("footerBookingCta={false}");
    expect(rooms).toContain('aria-label={`${c("nav.enquire")}: ${c(`room.${category}`)}`}');
    // Card links name their room so repeated labels stay distinct,
    // and the listed card books its own room, not a generic search.
    const card = source("src/components/RoomCard.tsx");
    expect(card).toContain('aria-label={`${c("stay.request")}:');
    const listed = source("src/components/BookingProperty.tsx");
    expect(listed).toContain(
      'aria-label={`${c("stay.request")}: ${importedText(room.name, lang)}`}',
    );
    expect(listed).toContain("roomId: room.id");
    expect(listed).toContain("langSearch(lang)");
    // Header primary, footer guest link and mobile dock stay for conversion.
    const chrome = source("src/components/SiteChrome.tsx");
    expect(chrome.match(/variant="hospitality"/g)).toHaveLength(2);
    expect(chrome).toContain('{ to: "/book", key: "nav.enquire", icon: CalendarDays }');
  });

  it("#83 floating support is compact on small screens and clears forms/footer", () => {
    for (const path of [
      "src/components/SupportChatWidget.tsx",
      "src/components/SupportChatEntry.tsx",
    ]) {
      const text = source(path);
      expect(text, path).toContain("support-compact");
      expect(text, path).toContain("size-12");
      expect(text, path).toContain("hidden sm:inline");
      expect(text, path).toContain("support-floating fixed end-4");
    }
    // Icon-only still has a full accessible name.
    expect(source("src/components/SupportChatEntry.tsx")).toContain('aria-label={copy("open")}');
    const css = source("src/styles.css");
    expect(css).toContain("scroll-padding-bottom: calc(156px");
    expect(css).toContain(".support-safe-footer");
  });

  it("#86 rate prices validate inline, including seasonal rows, in Arabic", () => {
    expect(validateRatePriceInput("")).toEqual({ ok: false, error: "required" });
    expect(validateRatePriceInput("0")).toEqual({ ok: false, error: "invalid" });
    expect(validateRatePriceInput("-5")).toEqual({ ok: false, error: "invalid" });
    expect(validateRatePriceInput("12.345")).toEqual({ ok: false, error: "invalid" });
    expect(validateRatePriceInput("100001")).toEqual({ ok: false, error: "tooHigh" });
    expect(validateRatePriceInput("120.50")).toEqual({ ok: true, value: 120.5, minor: 12050 });
    expect(validateRatePriceInput("١٢٠٫٥")).toEqual({ ok: true, value: 120.5, minor: 12050 });
    expect(validateRatePriceInput("1,200")).toEqual({ ok: true, value: 1200, minor: 120000 });
    expect(validateSeasonalDates([{ start: "", end: "" }], 0)).toBe("invalid");
    expect(
      validateSeasonalDates(
        [
          { start: "2027-01-01", end: "2027-01-10" },
          { start: "2027-01-05", end: "2027-01-20" },
        ],
        1,
      ),
    ).toBe("overlap");
    expect(validateSeasonalDates([{ start: "2027-01-01", end: "2027-01-10" }], 0)).toBeNull();

    const rates = source("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain("onBlur={() => setPriceTouched(true)}");
    expect(rates).toContain("plan-season-${i}-price-error");
    expect(rates).toContain("plan-season-${i}-dates-error");
    expect(dashboardCopyFor("ar", "ratePriceRequired")).toContain("سعر الليلة");
    expect(dashboardCopyFor("ar", "seasonalRatePriceInvalid")).toContain("سعر موسمي");
    expect(dashboardCopyFor("ar", "seasonalDatesOverlap")).toContain("بتتداخل");
  });

  it("#89 every price renderer uses the one formatMoney form, wrapped in bdi", () => {
    expect(formatMinor(125400, "ar")).toBe(formatMoney(1254, "ar"));
    expect(formatMinor(125400, "ar")).toBe("1,254.00 دولار أمريكي");
    expect(formatMinor(125400, "en")).toBe(formatMoney(1254, "en"));
    // Audit money and numbers match the dashboard form, no US$ scramble.
    const lines = auditDetailLines({ amountMinor: 125400, count: 12 }, "ar");
    expect(lines.find((line) => line.label === "المبلغ")?.value).toBe("1,254.00 دولار أمريكي");
    expect(lines.find((line) => line.label === "العدد")?.value).toBe("12");
    // No ad-hoc dollar-sign price formatting left in the rates editor.
    expect(source("src/routes/_authenticated/admin.rates.tsx")).not.toContain("`$${");
    // JSX price expressions are bidi-isolated (string placeholders in
    // sentences keep the formatMoney text, which is already RTL-safe).
    for (const path of [
      "src/routes/book.checkout.tsx",
      "src/components/booking/PriceSummary.tsx",
      "src/components/DiscountBadge.tsx",
      "src/routes/_authenticated/admin.deposits.tsx",
    ]) {
      const lines = source(path).split("\n");
      const bare = lines.filter(
        (line, index) =>
          /\{(price|displayPrice|formatMinor)\(/.test(line) &&
          !line.includes("<bdi") &&
          !line.includes("${") &&
          !(lines[index - 1] ?? "").includes("<bdi"),
      );
      expect(bare, path).toEqual([]);
    }
  });

  it("#52 remaining English leaves the Arabic UI (Tab/Google/USD/test data excepted)", () => {
    const staging = source("src/components/StagingDashboardLogin.tsx");
    expect(staging).not.toContain(">Staging Dashboard<");
    expect(staging).not.toContain("Internal staging access only");
    expect(guestCopyFor("ar", "stagingDashboardTitle")).toContain("بيئة التجربة");
    expect(guestCopyFor("ar", "username")).toBe("اسم المستخدم");
    expect(interfaceCopy("ar", "Previous slide")).toBe("الشريحة اللي قبلها");
    expect(interfaceCopy("ar", "Next slide")).toBe("الشريحة اللي بعدها");
    expect(source("src/routes/image-sources.tsx")).not.toContain(
      "Images are resized and converted to WebP.\n",
    );
    expect(source("src/components/SiteChrome.tsx")).not.toContain('|| "Image sources"');
    // Unknown audit codes/fields are named in Arabic, never raw English.
    const lines = auditDetailLines({ mystery_flag: "some_unknown_state" }, "ar");
    expect(lines[0]?.label).not.toMatch(/[A-Za-z]/);
    expect(lines[0]?.value).not.toMatch(/[A-Za-z]/);
    // Browser-tab titles cover every dashboard section.
    const metadata = source("src/components/LocalizedPageMetadata.tsx");
    for (const path of ["/admin/messages", "/admin/support", "/admin/audit", "/admin/emails"]) {
      expect(metadata).toContain(`path === "${path}"`);
    }
  });

  it("#91 the dashboard must-change screen explains the temporary password", () => {
    const admin = source("src/routes/_authenticated/admin.tsx");
    expect(admin).toContain('dc("mustChangePasswordExplain")');
    expect(admin).toContain('dc("mustChangePasswordAction")');
    const explain = dashboardCopyFor("ar", "mustChangePasswordExplain");
    expect(explain).toContain("كلمة مرور مؤقتة");
    expect(explain).toContain("هتقف");
    expect(dashboardCopyFor("en", "mustChangePasswordExplain")).toContain("temporary password");
    expect(dashboardCopyFor("ar", "mustChangePasswordAction")).toContain("كلمة المرور الجديدة");
  });
});

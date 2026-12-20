import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct 45-47", () => {
  it("#45 settings displays the actual per-room deposit percentages from Rates", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).toContain('dc("depositSingleSourceHint")');
    expect(settings).toContain("canonicalRoomCategories(bookingData.categories).map");
    expect(settings).toContain("category.depositPercent ?? 0");
    expect(settings).not.toContain('t("admin.depositPercent")');
  });

  it("#46 footer contact details come from settings, including the map", () => {
    const chrome = read("src/components/SiteChrome.tsx");
    expect(chrome).toContain("const ct = data.settings.contact");
    expect(chrome).toContain("ct.phone");
    expect(chrome).toContain("ct.email");
    expect(chrome).toContain("ct.mapUrl");
    expect(read("src/routes/_authenticated/admin.settings.tsx")).toContain("missingContact");
  });

  it("#47 offline success explains any balance and offers clear next actions", () => {
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    expect(modal).toContain("created.reference");
    expect(modal).toContain('o("confirmBlockedBalance")');
    expect(modal).toContain('o("viewReservation")');
    expect(modal).toContain('o("done")');
  });
});

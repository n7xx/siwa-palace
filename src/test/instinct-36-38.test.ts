import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { intendedCatalogChangePresent } from "@/lib/booking/db";
import { emptyBookingData } from "@/lib/booking/seed";
import type { BookingData, RoomCategory } from "@/lib/booking/types";

const source = (path: string) => readFileSync(path, "utf8");
const category = (patch: Partial<RoomCategory> = {}): RoomCategory => ({
  id: "client-id",
  name: { en: "Double", ar: "مزدوجة" } as RoomCategory["name"],
  description: { en: "Sea view", ar: "إطلالة بحر" } as RoomCategory["description"],
  maxOccupancy: 2,
  beds: "Queen",
  amenities: ["wifi"],
  photos: [],
  depositPercent: 25,
  active: true,
  ...patch,
});
const data = (categories: RoomCategory[]): BookingData => ({
  ...emptyBookingData(),
  categories,
  rooms: [],
  ratePlans: [],
});

describe("Instinct 36-38", () => {
  it("#36 dark booking steps use full-strength labels, borders and connectors", () => {
    const journey = source("src/components/booking/BookingJourney.tsx");
    expect(journey).toContain("dark:border-foreground/75");
    expect(journey).toContain("dark:bg-foreground/75");
    expect(journey).toContain("dark:border-primary dark:text-foreground");
    expect(journey).not.toContain("dark:bg-foreground/40");
    expect(journey).not.toContain("dark:border-foreground/45");
  });

  it("#37 footer visibly names and links 4 Creative without a Facebook icon", () => {
    const chrome = source("src/components/SiteChrome.tsx");
    expect(chrome).toContain('c("footer.developedBy")');
    expect(chrome).toContain(">4 Creative</span>");
    expect(chrome).toContain('href="https://www.facebook.com/4crevtive"');
    const credit = chrome.slice(chrome.indexOf('href="https://www.facebook.com/4crevtive"'));
    expect(credit.slice(0, credit.indexOf("</a>"))).not.toContain("<Facebook");
  });

  it("#38 recovered category save requires every changed field, not just its name", () => {
    const wanted = category();
    expect(
      intendedCatalogChangePresent(
        data([]),
        data([wanted]),
        data([{ ...wanted, id: "server-id" }]),
      ),
    ).toBe(true);
    expect(
      intendedCatalogChangePresent(
        data([]),
        data([wanted]),
        data([{ ...wanted, id: "server-id", depositPercent: 0, active: false }]),
      ),
    ).toBe(false);

    const before = category({ id: "same-id", depositPercent: 25 });
    const edited = { ...before, depositPercent: 40 };
    expect(intendedCatalogChangePresent(data([before]), data([edited]), data([before]))).toBe(
      false,
    );
    expect(intendedCatalogChangePresent(data([before]), data([edited]), data([edited]))).toBe(true);

    const inventory = source("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain(
      'r.recovered ? dc("categorySavedRefresh") : (success ?? o("saved"))',
    );
    expect(inventory).toContain("if (r?.ok) setEditCat(null)");
  });
});

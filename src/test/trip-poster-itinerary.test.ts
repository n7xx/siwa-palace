import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { ALL_LANGUAGES } from "@/lib/i18n";
import { TRIP_CATALOG_LANGS, isTripFallback, loadTripCatalog } from "@/lib/destination/trip";

const OLD_ITINERARY = [
  "Three days, at an oasis pace",
  "History & living heritage",
  "Water & sunset",
  "Mountains & desert",
  "A suggested sequence, not a scheduled tour",
  "Leave Shali for the softer late-afternoon light",
  "ثلاثة أيام على إيقاع الواحة",
  "التاريخ والتراث الحي",
];

describe("poster trip itinerary", () => {
  it("ships a dedicated catalog for all 43 supported locales with no fallback", async () => {
    expect(ALL_LANGUAGES).toHaveLength(43);
    expect([...TRIP_CATALOG_LANGS].sort()).toEqual(
      ALL_LANGUAGES.map((language) => language.code).sort(),
    );
    for (const { code } of ALL_LANGUAGES) {
      const resolved = await loadTripCatalog(code);
      expect(resolved.fallback, code).toBe(false);
      expect(resolved.catalogLang, code).toBe(code);
      expect(isTripFallback(code), code).toBe(false);
      const { copy } = resolved;
      expect(copy.brand, code).toBe("Siwa Palace Eco-Lodge");
      expect(copy.tagline.trim(), code).toBeTruthy();
      expect(copy.slogan.trim(), code).toBeTruthy();
      expect(copy.title.trim(), code).toBeTruthy();
      expect(copy.safariNote.trim(), code).toBeTruthy();
      expect(
        copy.days.map((day) => day.items.length),
        code,
      ).toEqual([4, 5, 6]);
      expect(copy.features, code).toHaveLength(5);
      for (const value of [
        ...copy.days.flatMap((day) => [day.title, ...day.items]),
        copy.featuresTitle,
        ...copy.features,
      ]) {
        expect(value.trim(), code).toBeTruthy();
      }
      // The poster left room prices blank; no price may be invented here.
      expect(JSON.stringify(copy), code).not.toMatch(/USD|\$|€|£|\bprice\b/i);
    }
    expect(isTripFallback("xx")).toBe(true);
    expect((await loadTripCatalog("xx")).fallback).toBe(true);
  }, 15_000);

  it("carries the exact poster content in English", async () => {
    const { copy } = await loadTripCatalog("en");
    expect(copy.tagline).toBe("Nature.. Culture.. Relax");
    expect(copy.slogan).toBe("More than a stay, It's an experience.");
    expect(copy.days[0]?.items).toEqual([
      "Arrival and check-in",
      "Sunset at Fatnas",
      "Dinner at a camp or restaurant",
      "Return to the hotel",
    ]);
    expect(copy.days[1]?.items).toEqual([
      "Breakfast",
      "Salt Lakes",
      "Cleopatra's Spring",
      "Alexander the Great",
      "Safari (optional)",
    ]);
    expect(copy.days[2]?.items).toEqual([
      "Breakfast",
      "Mountain of the Dead",
      "Shali Castle",
      "Siwi House",
      "Return to the hotel to rest",
      "Market, bazaars and handicrafts",
    ]);
    expect(copy.features).toEqual([
      "Prime Location",
      "Daily Open Buffet Breakfast",
      "Trips Arrangement",
      "Safety & Comfort",
      "Authentic Experience",
    ]);
    expect(copy.safariNote).toBe("Safari is optional.");
  });

  it("translates the poster in the core and extra locales instead of copying English", async () => {
    const english = (await loadTripCatalog("en")).copy;
    for (const code of ["ar", "fr", "de", "it", "es", "ru"] as const) {
      const { copy } = await loadTripCatalog(code);
      expect(copy.slogan, code).not.toBe(english.slogan);
      expect(copy.title, code).not.toBe(english.title);
      expect(copy.features[1], code).not.toBe(english.features[1]);
    }
    for (const { code } of ALL_LANGUAGES) {
      if (code === "en" || code === "en-GB") continue;
      const { copy } = await loadTripCatalog(code);
      expect(copy.slogan, code).not.toBe(english.slogan);
    }
    const arabic = (await loadTripCatalog("ar")).copy;
    expect(arabic.days[1]?.items.join(" ")).toContain("بحيرات الملح");
    expect(arabic.days[2]?.items.join(" ")).toContain("قلعة شالي");
    expect(arabic.features.join(" ")).toContain("بوفيه مفتوح");
  }, 15_000);

  it("replaced the old itinerary in every existing destination catalog", async () => {
    const source = JSON.parse(readFileSync("src/lib/destination/copy.json", "utf8")) as Record<
      string,
      Record<string, string>
    >;
    const catalogs: [string, Record<string, string>][] = [
      ["en", source["en"] ?? {}],
      ["ar", source["ar"] ?? {}],
      ...readdirSync("src/lib/destination/translations")
        .filter((file) => file.endsWith(".json"))
        .map(
          (file) =>
            [
              file.replace(".json", ""),
              JSON.parse(
                readFileSync(`src/lib/destination/translations/${file}`, "utf8"),
              ) as Record<string, string>,
            ] as [string, Record<string, string>],
        ),
    ];
    expect(catalogs).toHaveLength(19);
    for (const [code, catalog] of catalogs) {
      const { copy } = await loadTripCatalog(code);
      expect(catalog["itinerary"], code).toBe(copy.title);
      for (const [index, day] of copy.days.entries()) {
        expect(catalog[`day${index + 1}`], code).toBe(day.title);
        expect(catalog[`day${index + 1}Body`], code).toBe(day.items.join(" · "));
      }
      for (const old of OLD_ITINERARY) {
        expect(JSON.stringify(catalog), `${code}: ${old}`).not.toContain(old);
      }
    }
  });

  it("renders the poster section flat, without an obvious shadow", () => {
    const page = readFileSync("src/routes/destination.tsx", "utf8");
    const section = page.slice(
      page.indexOf("function TripSection"),
      page.indexOf("function DestinationPage"),
    );
    expect(section).toContain("copy.brand");
    expect(section).toContain("copy.features");
    expect(section).not.toMatch(/shadow-/);
    for (const old of OLD_ITINERARY) expect(page).not.toContain(old);
  });
});

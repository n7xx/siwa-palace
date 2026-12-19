import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { ALL_LANGUAGES, loadBaseLang } from "@/lib/i18n";
import { EXTRA_LANGUAGES, loadExtraLang, tx } from "@/lib/locales";
import { COPY, copyFor } from "@/lib/site-copy";
import {
  DESTINATION_CATALOG_LANGS,
  destinationCatalogLang,
  isDestinationFallback,
  loadDestinationCatalog,
} from "@/lib/destination/copy";
import { interfaceCopy } from "@/lib/interface-copy";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { importListingBooking, importListingEditorial } from "@/lib/booking-listing";
import { emptyBookingData } from "@/lib/booking/seed";
import { seedData } from "@/lib/store";
import {
  assertListingSeedAllowed,
  buildListingSeedRows,
  listingSeedAllowExisting,
} from "@/lib/listing-seed";

const ROOM_NOTE = COPY["room.photoNote"];
const ROOM_BADGE = COPY["room.photoBadge"];
const FALLBACK_NOTE = COPY["dest.catalogFallback"];

describe("Phase 1B remediation: honest metadata and labels", () => {
  it("home SEO and OG metadata do not claim actual hotel photographs", () => {
    const source = readFileSync("src/routes/index.tsx", "utf8");
    expect(source).not.toContain("actual hotel photographs");
    expect(source).not.toContain('content: "Hotel photographs');
  });

  it("admin inventory placeholder badge is translated in all seven authored languages", async () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"] as const) {
      await loadBaseLang(lang);
      const text = interfaceCopy(lang, "Placeholder — awaiting owner photos");
      expect(text.trim(), lang).not.toBe("");
      expect(text, lang).not.toBe(interfaceCopy(lang, "Missing translation"));
    }
  });
});

describe("Phase 1B remediation: destination catalogs and fallback", () => {
  it("every existing destination catalog has an honest non-empty photoNote", () => {
    const source = JSON.parse(readFileSync("src/lib/destination/copy.json", "utf8")) as Record<
      string,
      Record<string, string>
    >;
    for (const lang of ["en", "ar"]) {
      expect(source[lang]?.["photoNote"]?.trim(), lang).toBeTruthy();
      expect(source[lang]?.["photoNote"]).not.toMatch(/real destination photographs/i);
    }
    const files = readdirSync("src/lib/destination/translations").filter((f) =>
      f.endsWith(".json"),
    );
    expect(files).toHaveLength(17);
    for (const file of files) {
      const catalog = JSON.parse(
        readFileSync(`src/lib/destination/translations/${file}`, "utf8"),
      ) as Record<string, string>;
      expect(catalog["photoNote"]?.trim(), file).toBeTruthy();
      expect(catalog["photoNote"], file).not.toMatch(/real destination photographs/i);
    }
    expect(DESTINATION_CATALOG_LANGS).toHaveLength(19);
  });

  it("resolves a catalog without crashing for all 43 supported locales", async () => {
    expect(ALL_LANGUAGES).toHaveLength(43);
    let fallbacks = 0;
    for (const { code } of ALL_LANGUAGES) {
      const resolved = await loadDestinationCatalog(code);
      expect(resolved.dictionary["photoNote"]?.trim(), code).toBeTruthy();
      expect(resolved.dictionary["shali.name"]?.trim(), code).toBeTruthy();
      if (resolved.fallback) {
        fallbacks += 1;
        expect(resolved.catalogLang, code).toBe("en");
      } else {
        expect(resolved.catalogLang, code).toBe(code);
      }
    }
    expect(fallbacks).toBe(24);
  });

  it("falls back explicitly for missing and invalid locales", async () => {
    for (const lang of ["fr", "de", "it", "es", "ru", "xx", "", null, undefined, 42]) {
      expect(destinationCatalogLang(lang)).toBe("en");
      expect(isDestinationFallback(lang)).toBe(true);
      const resolved = await loadDestinationCatalog(lang);
      expect(resolved.fallback).toBe(true);
      expect(resolved.dictionary["photoNote"]).toContain("placeholder");
    }
    expect(destinationCatalogLang("nl")).toBe("nl");
    expect(isDestinationFallback("nl")).toBe(false);
    expect(destinationCatalogLang("ar")).toBe("ar");
  });
});

describe("Phase 1B remediation: extra-locale placeholder notices", () => {
  it("returns non-empty room, gallery, admin and fallback notices in all 36 extra locales", async () => {
    expect(EXTRA_LANGUAGES).toHaveLength(36);
    for (const { code } of EXTRA_LANGUAGES) {
      await loadExtraLang(code);
      for (const english of [ROOM_NOTE, ROOM_BADGE, FALLBACK_NOTE]) {
        expect(tx(code, english).trim(), `${code}: ${english}`).toBeTruthy();
      }
      expect(copyFor(code, "room.photoNote").trim(), code).toBeTruthy();
      expect(copyFor(code, "room.photoBadge").trim(), code).toBeTruthy();
      expect(copyFor(code, "dest.catalogFallback").trim(), code).toBeTruthy();
      expect(interfaceCopy(code, "Placeholder — awaiting owner photos").trim(), code).toBeTruthy();
      if (code !== "en-GB") {
        expect(tx(code, ROOM_NOTE), code).not.toBe(ROOM_NOTE);
        expect(tx(code, ROOM_BADGE), code).not.toBe(ROOM_BADGE);
      }
    }
  }, 15_000);
});

describe("Phase 1B remediation: listing seed safety", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("writes factual placeholder flags from import data", () => {
    const rows = buildListingSeedRows(
      importListingBooking(emptyBookingData()),
      importListingEditorial(seedData()),
    );
    expect(rows.gallery_items).toHaveLength(63);
    expect(rows.gallery_items.every((row) => row["is_placeholder"] === true)).toBe(true);
    expect(rows.room_categories).toHaveLength(3);
  });

  it("refuses to rerun against populated tables without explicit opt-in", () => {
    expect(() => assertListingSeedAllowed({}, false)).not.toThrow();
    expect(() =>
      assertListingSeedAllowed({ gallery_items: 0, room_categories: 0 }, false),
    ).not.toThrow();
    expect(() => assertListingSeedAllowed({ gallery_items: 1 }, false)).toThrow(/Refusing to seed/);
    expect(() => assertListingSeedAllowed({ room_categories: 4 }, false)).toThrow(
      /SEED_LISTING_ALLOW_EXISTING=1/,
    );
    expect(() => assertListingSeedAllowed({ gallery_items: 1 }, true)).not.toThrow();
    expect(listingSeedAllowExisting("1")).toBe(true);
    expect(listingSeedAllowExisting("true")).toBe(false);
    expect(listingSeedAllowExisting(undefined)).toBe(false);
  });
});

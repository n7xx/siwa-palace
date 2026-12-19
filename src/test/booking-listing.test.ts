import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  importListingBooking,
  importListingEditorial,
  listedRooms,
  listedRoomPhotos,
  listingSource,
} from "@/lib/booking-listing";
import { listingCopy, importedText } from "@/lib/booking-listing-copy";
import { EXTRA_LANGUAGES, loadExtraLang } from "@/lib/locales";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { seedData } from "@/lib/store";
import { seedBookingData } from "./fixtures/booking-fixture";
import { categoryAvailability } from "@/lib/booking/engine";

describe("Owner supplied property content import", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("imports the real Single, Double and Triple categories", () => {
    expect(listedRooms.map((room) => room.id)).toEqual([
      "listing-single",
      "listing-double",
      "listing-triple",
    ]);
    expect(listedRooms.map((room) => room.beds)).toEqual([1, 2, 3]);
    expect(listedRooms.map((room) => room.areaM2)).toEqual([null, 10, 15]);
    const after = importListingBooking(seedBookingData());
    expect(after.categories.slice(-3).map((c) => c.name.en)).toEqual([
      "Single",
      "Double",
      "Triple",
    ]);
  });
  it("does not turn listing descriptions into saleable stock or invented prices", () => {
    const before = seedBookingData();
    const after = importListingBooking(before);
    expect(after.rooms).toBe(before.rooms);
    expect(after.ratePlans).toBe(before.ratePlans);
    expect(after.reservations).toBe(before.reservations);
    expect(after.payments).toBe(before.payments);
    expect(categoryAvailability(after, "listing-double", "2026-10-23", "2026-10-25")).toBe(0);
  });
  it("retains owner edits and deleted records on subsequent loads", () => {
    const first = importListingEditorial(seedData());
    const edited = {
      ...first,
      gallery: first.gallery.filter((photo) => photo.id !== "listing-photo-928885334"),
      content: first.content.map((block) =>
        block.id === "listing-home-overview"
          ? { ...block, body: { ...block.body, en: "Owner story" } }
          : block,
      ),
    };
    expect(importListingEditorial(edited)).toBe(edited);
    expect(edited.content.find((block) => block.id === "listing-home-overview")?.body.en).toBe(
      "Owner story",
    );
  });
  it("preserves owner changes to the selected-language text", async () => {
    expect(importedText({ en: "Double", ar: "اسم الغرفة من المالك" }, "ar")).toBe(
      "اسم الغرفة من المالك",
    );
    await loadExtraLang("ja");
    expect(importedText({ en: "Double" }, "ja")).toBeTruthy();
    expect(importedText({ en: "New owner text" }, "ja")).toBe("");
  });
  it("preserves owner contact information and hero priority", () => {
    const before = seedData();
    before.settings.contact.address = "Owner address";
    before.gallery = [
      {
        id: "owner-photo",
        url: "/owner.jpg",
        type: "image",
        categoryId: null,
        category: "hero",
        caption: { en: "Owner", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
        alt: "Owner",
        visible: true,
        order: 0,
        isPlaceholder: false,
      },
    ];
    const after = importListingEditorial(before);
    expect(after.settings.contact.address).toBe("Owner address");
    expect(after.gallery[0]?.id).toBe("owner-photo");
  });
  it("keeps all 63 photo identifiers and source-associated room galleries", () => {
    expect(listingSource.photoIds).toHaveLength(63);
    expect(listedRoomPhotos("listing-double")).toHaveLength(4);
    expect(listedRoomPhotos("listing-triple")).toHaveLength(2);
    expect(listedRoomPhotos("listing-single")).toHaveLength(0);
    expect(
      listedRoomPhotos("listing-double").every((photo) => photo.url.includes("placeholder")),
    ).toBe(true);
  });
  it("has complete extra-language translations for the new property catalog", () => {
    for (const { code } of EXTRA_LANGUAGES) {
      const dict = JSON.parse(readFileSync(`src/lib/locales/${code}.json`, "utf8"));
      for (const english of Object.values(listingCopy))
        expect(dict[english], `${code}: ${english}`).toBeTruthy();
    }
  });
});

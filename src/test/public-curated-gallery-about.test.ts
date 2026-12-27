import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("public rooms, gallery, about and impressions", () => {
  it("puts the rooms section before the hotel facts on home and rooms", () => {
    const home = read("../routes/index.tsx");
    expect(home.indexOf('id="property-rooms"')).toBeGreaterThan(-1);
    expect(home.indexOf('id="property-rooms"')).toBeLessThan(home.indexOf("<HotelFactsSection />"));
    const rooms = read("../routes/rooms.index.tsx");
    expect(rooms.indexOf("stay.roomsTitle")).toBeGreaterThan(-1);
    expect(rooms.indexOf("stay.roomsTitle")).toBeLessThan(rooms.indexOf("<HotelFactsSection />"));
  });

  it("shows only the curated home-impressions set in the public gallery", () => {
    const gallery = read("../routes/gallery.tsx");
    expect(gallery).toContain("category.slug === MEDIA_SLOTS.homeImpressions");
    expect(gallery).toContain("g.visible");
    expect(gallery).not.toContain("supplementaryGroups");
    expect(gallery).not.toContain("groupGalleryItems");
    expect(gallery).not.toContain("data.rooms");
  });

  it("opens the clicked about photograph in a lightbox and links the location", () => {
    const about = read("../routes/about.tsx");
    expect(about).toContain("setLightboxPhoto(photo)");
    expect(about).toContain("setLightboxPhoto(story)");
    expect(about).toContain("<Dialog");
    expect(about).not.toContain('to="/gallery"');
    expect(about).toContain('id="location"');
    expect(about).toContain('c("contact.map")');
    expect(about).toContain("mapUrl");
  });

  it("keeps impressions to the selected set with a neutral caption fallback", () => {
    const home = read("../routes/index.tsx");
    expect(home).toContain("resolveMediaItems(data, MEDIA_SLOTS.homeImpressions)");
    expect(home).not.toContain("const ownerImpressions = curated.slice");
    expect(home).toContain('photoCaptionText(img.caption, lang, l("photos"))');
    const ar = read("../lib/tuple-copy/ar.ts");
    expect(ar).toContain('"home.galleryTitle": "أجمل صور الفندق"');
    expect(ar).not.toContain("الضوء والماء والأرض");
    const en = read("../lib/tuple-copy/en.ts");
    expect(en).not.toContain("Light, water and earth");
  });
});

import { describe, expect, it } from "vitest";
import { brandImageMetadata, socialImageUrl } from "@/lib/social-metadata";
import { HERO, PLACES } from "@/lib/destination/guide";
import { bookingPhotoAssets } from "@/lib/booking-photo-assets";

describe("Social image metadata", () => {
  it("creates absolute matching branded social tags on the site origin", () => {
    const tags = brandImageMetadata();
    const og = tags.find((tag) => tag.property === "og:image")?.content;
    expect(og).toMatch(/^https:\/\//);
    expect(og).toBe(tags.find((tag) => tag.name === "twitter:image")?.content);
    expect(og).not.toContain("lovable");
    expect(og).not.toContain("__l5e");
  });
  it("uses the configured public origin when one is provided", () => {
    expect(socialImageUrl("https://hotel.example")).toMatch(/^https:\/\/hotel\.example\//);
  });
  it("falls back to the Siwa Palace domain for invalid origins", () => {
    expect(socialImageUrl("not-a-url")).toMatch(/^https:\/\/siwapalace\.com\//);
    expect(socialImageUrl("http://hotel.example")).toMatch(/^https:\/\/siwapalace\.com\//);
  });
  it("serves destination guide hero locally, licensed place photos with credits, rest placeholder", () => {
    expect(HERO.src).not.toContain("placeholder");
    expect(HERO.src).not.toContain("lovable");
    expect(PLACES).toHaveLength(12);
    const photographed = PLACES.filter((place) => place.credit);
    expect(photographed.map((place) => place.id).sort()).toEqual([
      "bir",
      "cleopatra",
      "dakrour",
      "dunes",
      "fatnas",
      "mawta",
      "museum",
      "oracle",
      "reserve",
      "salt",
      "shali",
      "umm",
    ]);
    for (const place of PLACES) {
      expect(place.image).not.toContain("lovable");
      if (place.credit) {
        expect(place.image).not.toContain("placeholder");
        expect(place.srcSet).toMatch(/\d+w/);
        expect(place.credit).toContain("Wikimedia Commons");
      } else {
        expect(place.image).toContain("/placeholder.svg");
      }
    }
  });
  it("resolves every retired listing photo identifier to the local placeholder", () => {
    const urls = Object.values(bookingPhotoAssets);
    expect(urls).toHaveLength(63);
    for (const url of urls) {
      expect(url).toContain("/placeholder.svg");
      expect(url).not.toContain("__l5e");
    }
  });
});

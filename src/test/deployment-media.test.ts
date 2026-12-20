import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brandImageMetadata, socialImageUrl } from "@/lib/social-metadata";
import { PLACES } from "@/lib/destination/guide";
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
  it("destination guide carries no bundled landmark stock; owner slots supply photos", () => {
    expect(PLACES).toHaveLength(12);
    for (const place of PLACES) {
      expect(place).not.toHaveProperty("image");
      expect(place).not.toHaveProperty("credit");
    }
    const route = readFileSync("src/routes/destination.tsx", "utf8");
    expect(route).toContain("destination-${place.id}");
    expect(route).toContain("PlaceholderImage");
    expect(route).not.toContain("place.credit");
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

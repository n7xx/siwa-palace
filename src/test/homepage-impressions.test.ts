import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("homepage Siwa impressions", () => {
  it("uses owner-curated media only, never illustrative destination stock", () => {
    const overview = read("../components/BookingProperty.tsx");
    expect(overview).toContain("ownerMediaPool");
    expect(overview).not.toContain("editorial-media");
    expect(overview).not.toContain("gal.illustrative");
    const home = read("../routes/index.tsx");
    expect(home).toContain("ownerMediaPool");
    expect(home).toContain("MEDIA_SLOTS.homeImpressions");
    expect(home).toContain("MEDIA_SLOTS.trip");
    expect(home).not.toContain("editorial-media");
    expect(home).not.toContain("DestFigure");
    expect(home).not.toContain('c("gal.illustrative")');
    expect(home).not.toContain('c("gal.awaiting")');
  });
});

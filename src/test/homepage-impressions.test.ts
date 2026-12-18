import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEST } from "@/lib/editorial-media";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("homepage Siwa impressions", () => {
  it("uses credited licensed Siwa photography instead of empty placeholders", () => {
    for (const image of [DEST.zeitoun, DEST.reflection, DEST.dakrourDay, DEST.dakrourDusk]) {
      expect(image.src).toContain(".webp");
      expect(image.srcSet).toContain("768w");
      expect(image.credit).toContain("Pexels License");
      expect(image.source).toMatch(/^https:\/\/www\.pexels\.com\/photo\//);
    }
    const overview = read("../components/BookingProperty.tsx");
    expect(overview).toContain("DEST.zeitoun");
    expect(overview).not.toContain(
      '<PlaceholderImage className="col-span-2 aspect-[4/3] rounded-lg sm:col-span-4" />',
    );
    const home = read("../routes/index.tsx");
    expect(home).toContain("editorialImpressions");
    expect(home).toContain("ownerImpressions.length > 0");
    expect(home).toContain('c("gal.illustrative")');
  });
});

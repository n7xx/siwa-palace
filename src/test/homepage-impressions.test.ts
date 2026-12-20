import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
describe("homepage Siwa impressions", () => {
  it("uses owner curated photography only", () => {
    const home = read("../routes/index.tsx");
    expect(home).toContain("ownerImpressions");
    expect(home).not.toContain("editorialImpressions");
    expect(home).not.toContain('c("gal.illustrative")');
    expect(read("../components/BookingProperty.tsx")).toContain("MEDIA_SLOTS.homeImpressions");
  });
});

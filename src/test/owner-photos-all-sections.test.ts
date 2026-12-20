import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
describe("owner photos in every public section", () => {
  it("does not render illustrative editorial stock or captions", () => {
    for (const f of [
      "src/routes/index.tsx",
      "src/routes/about.tsx",
      "src/routes/rooms.index.tsx",
      "src/routes/gallery.tsx",
      "src/routes/destination.tsx",
      "src/components/BookingProperty.tsx",
      "src/components/Editorial.tsx",
    ]) {
      const s = read(f);
      expect(s, f).not.toContain("DEST.");
      expect(s, f).not.toContain("DEST_LIST");
      expect(s, f).not.toContain('c("gal.illustrative")');
    }
  });
  it("plan journey falls back to curated owner photos", () => {
    expect(read("src/routes/destination.tsx")).toContain("MEDIA_SLOTS.homeImpressions");
  });
});

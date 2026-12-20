import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
describe("owner heroes without illustrative flash", () => {
  it("contact uses curated owner media and no illustrative caption", () => {
    const s = read("src/routes/contact.tsx");
    expect(s).toContain("MEDIA_SLOTS.homeImpressions");
    expect(s).not.toContain("DEST.palms");
    expect(s).not.toContain("gal.illustrative");
  });
  it("public heroes never fall back to editorial images", () => {
    for (const file of [
      "src/routes/index.tsx",
      "src/routes/about.tsx",
      "src/routes/contact.tsx",
      "src/routes/rooms.index.tsx",
      "src/routes/gallery.tsx",
      "src/routes/destination.tsx",
    ]) {
      const s = read(file);
      expect(s, file).not.toMatch(/DEST\.(hero|palms|shali|dusk|salt)\.src/);
      expect(s, file).not.toContain("HERO.src");
    }
    expect(read("src/routes/index.tsx")).not.toContain('rel: "preload"');
  });
  it("room surfaces use neutral placeholder instead of reference photos", () => {
    for (const file of [
      "src/components/RoomCard.tsx",
      "src/components/BookingProperty.tsx",
      "src/routes/book.index.tsx",
      "src/routes/rooms.$roomId.tsx",
      "src/routes/rooms.index.tsx",
    ])
      expect(read(file), file).not.toContain("roomReferencePhotos");
  });
});

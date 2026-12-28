import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLACE_IMAGES } from "@/lib/place-images";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("landmark image quality", () => {
  it("every guide place has a bundled high-resolution photo", () => {
    for (const id of [
      "shali",
      "oracle",
      "mawta",
      "umm",
      "salt",
      "cleopatra",
      "fatnas",
      "dunes",
      "dakrour",
      "reserve",
      "bir",
      "museum",
    ]) {
      expect(PLACE_IMAGES[id as keyof typeof PLACE_IMAGES], id).toBeTruthy();
      expect(PLACE_IMAGES[id as keyof typeof PLACE_IMAGES].width, id).toBeGreaterThanOrEqual(547);
    }
    // The three home-page places render full phone width at 2-3x DPR.
    for (const id of ["salt", "cleopatra", "dunes"]) {
      expect(PLACE_IMAGES[id as keyof typeof PLACE_IMAGES].width, id).toBeGreaterThanOrEqual(1200);
    }
  });

  it("home place cards use the bundled photos in a landscape ratio", () => {
    const home = read("../routes/index.tsx");
    expect(home).toContain("PLACE_IMAGES[p.id].src");
    expect(home).toContain("editorial-photo aspect-[4/3] overflow-hidden bg-sand");
    // No tall crop that upscales a landscape photo on phones.
    expect(home).not.toContain('ratio="aspect-[4/5]"\n                />\n              </Link>');
  });

  it("destination guide uses the bundled photos for every place", () => {
    const destination = read("../routes/destination.tsx");
    expect(destination).toContain(
      "const override = PLACE_IMAGES[place.id as keyof typeof PLACE_IMAGES];",
    );
    expect(destination).toContain('className="aspect-[4/3] w-full object-cover"');
  });
});

import { describe, expect, it } from "vitest";
import { roomPreferenceCategory, roomReferencePhotos } from "@/lib/room-reference-media";

describe("Room reference galleries", () => {
  it("provides ten local placeholder entries for every preference", () => {
    for (const category of ["single", "double", "triple"] as const) {
      const photos = roomReferencePhotos(category);
      expect(photos).toHaveLength(10);
      expect(new Set(photos.map((photo) => photo.url)).size).toBe(10);
      for (const photo of photos) {
        expect(photo.url).toContain("placeholder");
        expect(photo.url).not.toContain("__l5e");
        expect(photo.url).not.toContain("lovable");
        expect(photo.alt).toBeTruthy();
      }
    }
  });
  it("rotates the gallery order per preference category", () => {
    const double = roomReferencePhotos("double").map((photo) => photo.url);
    const single = roomReferencePhotos("single").map((photo) => photo.url);
    expect(single[0]).toBe(double[1]);
    expect(single[single.length - 1]).toBe(double[0]);
  });
  it("recognizes only explicit preference IDs without creating inventory", () => {
    expect(roomPreferenceCategory("preference-single")).toBe("single");
    expect(roomPreferenceCategory("preference-double")).toBe("double");
    expect(roomPreferenceCategory("preference-triple")).toBe("triple");
    expect(roomPreferenceCategory("arbitrary-room")).toBeUndefined();
  });
});

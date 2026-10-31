import { describe, expect, it } from "vitest";
import { roomPreferenceCategory, roomReferencePhotos } from "@/lib/room-reference-media";

describe("Room reference galleries", () => {
  it("provides ten unique attributed photographs for every preference", () => {
    for (const category of ["single", "double", "triple"] as const) {
      const photos = roomReferencePhotos(category);
      expect(photos).toHaveLength(10);
      expect(new Set(photos.map(photo => photo.url)).size).toBe(10);
      for (const photo of photos) {
        expect(photo.url).toMatch(/^\/__l5e\/assets-v1\//);
        expect(photo.credit).toBeTruthy();
        expect(photo.source).toMatch(/^https:\/\/www.pexels.com\//);
      }
    }
  });
  it("recognizes only explicit preference IDs without creating inventory", () => {
    expect(roomPreferenceCategory("preference-single")).toBe("single");
    expect(roomPreferenceCategory("preference-double")).toBe("double");
    expect(roomPreferenceCategory("preference-triple")).toBe("triple");
    expect(roomPreferenceCategory("arbitrary-room")).toBeUndefined();
  });
});
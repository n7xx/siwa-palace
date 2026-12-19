import { describe, expect, it } from "vitest";
import { mergeAdminGalleryDisplayUrls } from "@/lib/api/admin-data";
import { galleryDisplayUrl } from "@/lib/media";
import type { GalleryItem } from "@/lib/types";

const caption = { en: "Exam", ar: "امتحان", fr: "", de: "", it: "", es: "", ru: "" };
const item = (url: string, displayUrl?: string): GalleryItem => ({
  id: "gallery-1",
  url,
  ...(displayUrl ? { displayUrl } : {}),
  type: "image",
  categoryId: null,
  category: "rooms",
  caption,
  alt: "Exam",
  visible: true,
  order: 1,
  isPlaceholder: false,
});

describe("admin public gallery display URL", () => {
  it("keeps storage:// for saves but renders the public signed URL", () => {
    const objectId = "123e4567-e89b-42d3-a456-426614174000";
    const signed = `/api/storage/objects/${objectId}/download?exp=9999999999&sig=test`;
    const [merged] = mergeAdminGalleryDisplayUrls(
      [item(`storage://${objectId}`)],
      [item(signed, signed)],
    );
    expect(merged?.url).toBe(`storage://${objectId}`);
    expect(galleryDisplayUrl(merged)).toBe(signed);
  });

  it("never returns a bare storage reference as an image source", () => {
    expect(galleryDisplayUrl(item("storage://123e4567-e89b-42d3-a456-426614174000"))).toBe("");
  });
});

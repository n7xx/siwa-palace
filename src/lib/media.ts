import { galleryItemCategory } from "./gallery-categories";
import type { GalleryItem, StoreData } from "./types";

/**
 * Central media-slot registry.
 *
 * Every prominent image on the site resolves through a named slot. A slot is
 * filled by a visible gallery item assigned to the gallery category whose
 * slug matches the slot name and which has a real (non-placeholder) URL.
 * The owner replaces photography by adding/editing a gallery item in
 * Admin → Gallery and assigning it to the matching category — no page
 * component ever needs to be rebuilt or edited. Deactivating that category
 * empties the slot, exactly as it removes the group from the gallery.
 *
 * When a slot is empty, components render the clearly-labeled PlaceholderImage.
 */
export const MEDIA_SLOTS = {
  hero: "hero",
  experience: "experience",
  aboutStory: "about-story",
  rooms: "rooms",
  trip: "destination-trip",
  homeImpressions: "home-impressions",
} as const;

export type MediaSlot = (typeof MEDIA_SLOTS)[keyof typeof MEDIA_SLOTS];

/** Resolve the first visible, non-placeholder gallery item for a slot. */
/** Browser-loadable URL for a gallery item; never expose storage:// to img src. */
export function galleryDisplayUrl(item: GalleryItem | undefined): string {
  if (!item) return "";
  return item.displayUrl || (item.url.startsWith("storage://") ? "" : item.url);
}

export function resolveMedia(data: StoreData, slot: MediaSlot | string): GalleryItem | undefined {
  return data.gallery
    .filter((g) => {
      if (!g.visible || !g.url || g.isPlaceholder) return false;
      const category = galleryItemCategory(data.galleryCategories, g);
      if (category) return category.slug === slot && category.active;
      // Legacy payloads without category records resolve by slug alone.
      return g.category === slot;
    })
    .sort((a, b) => a.order - b.order)[0];
}

export function resolveMediaItems(data: StoreData, slot: MediaSlot | string): GalleryItem[] {
  return data.gallery
    .filter((g) => {
      if (!g.visible || !g.url || g.isPlaceholder || g.type !== "image") return false;
      const category = galleryItemCategory(data.galleryCategories, g);
      if (category) return category.slug === slot && category.active;
      return g.category === slot;
    })
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
export function gallerySrcSet(item: GalleryItem | undefined): string | undefined {
  return item?.srcSet;
}

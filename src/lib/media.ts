import type { GalleryItem, StoreData } from "./types";

/**
 * Central media-slot registry.
 *
 * Every prominent image on the site resolves through a named slot. A slot is
 * filled by a visible gallery item whose `category` matches the slot name and
 * which has a real (non-placeholder) URL. The owner replaces photography by
 * adding/editing a gallery item in Admin → Gallery with the matching category
 * — no page component ever needs to be rebuilt or edited.
 *
 * When a slot is empty, components render the clearly-labeled PlaceholderImage.
 */
export const MEDIA_SLOTS = {
  hero: "hero",
  experience: "experience",
  aboutStory: "about-story",
} as const;

export type MediaSlot = (typeof MEDIA_SLOTS)[keyof typeof MEDIA_SLOTS];

/** Resolve the first visible, non-placeholder gallery item for a slot. */
export function resolveMedia(data: StoreData, slot: MediaSlot): GalleryItem | undefined {
  return data.gallery
    .filter((g) => g.visible && g.category === slot && g.url && !g.isPlaceholder)
    .sort((a, b) => a.order - b.order)[0];
}

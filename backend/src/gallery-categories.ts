import { createHash } from "node:crypto";

/**
 * Gallery category slug rules, shared by the admin API and mirrored by the
 * dashboard helper (`src/lib/gallery-categories.ts`) and migration 0025.
 * A slug is the stable identifier media slots resolve through, so it is
 * chosen once at creation and never changes afterwards.
 */
export const GALLERY_CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Slugify an owner-entered label: lowercase, non-alphanumeric runs become
 * one hyphen, hyphens trimmed, capped at 60 characters. A label with no
 * slug-able characters (only punctuation or a non-Latin script) gets a
 * deterministic hash slug so the category still has a stable identifier
 * instead of collapsing into uncategorized.
 */
export function slugifyGalleryCategory(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  if (slug) return slug;
  const hash = createHash("md5").update(label.trim().toLowerCase()).digest("hex").slice(0, 8);
  return `category-${hash}`;
}

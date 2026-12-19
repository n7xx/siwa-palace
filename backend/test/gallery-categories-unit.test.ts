import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GALLERY_CATEGORY_SLUG_PATTERN,
  slugifyGalleryCategory,
} from "../src/gallery-categories.js";

test("gallery category slugify mirrors the dashboard and migration rules", () => {
  assert.equal(slugifyGalleryCategory("  Salt Lakes & Springs! "), "salt-lakes-springs");
  assert.equal(slugifyGalleryCategory("about--story"), "about-story");
  assert.equal(slugifyGalleryCategory("ROOMS"), "rooms");
  assert.equal(slugifyGalleryCategory("a".repeat(80)).length, 60);
  for (const label of ["Salt Lakes", "الغرف", "!!!", "Café Terrace"]) {
    assert.match(slugifyGalleryCategory(label), GALLERY_CATEGORY_SLUG_PATTERN, label);
  }
  // Non-Latin labels get a deterministic hash slug, never an empty one.
  assert.equal(slugifyGalleryCategory("الغرف"), slugifyGalleryCategory("الغرف"));
  assert.notEqual(slugifyGalleryCategory("الغرف"), slugifyGalleryCategory("المحيط"));
});

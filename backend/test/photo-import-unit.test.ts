import { test } from "node:test";
import assert from "node:assert/strict";
import { gallerySlug, ROOM_NAMES, storageId, validateManifest } from "../src/ops/photo-import.js";
test("photo import mapping and rooms", () => {
  assert.equal(gallerySlug("gallery"), "experience");
  assert.equal(gallerySlug("hero"), "hero");
  assert.equal(gallerySlug("rooms-section"), "rooms");
  assert.equal(gallerySlug("about"), "about-story");
  assert.equal(gallerySlug("destination-shali"), "destination-shali");
  assert.equal(gallerySlug("room-single"), null);
  assert.deepEqual(
    Object.values(ROOM_NAMES).map((x) => x.length),
    [5, 5, 5],
  );
  assert.equal(storageId("a".repeat(64)), storageId("a".repeat(64)));
  const item = (role: string) => ({
    role,
    order: 1,
    source: "x",
    file: "files/x.webp",
    sha256: "a".repeat(64),
    contentType: "image/webp",
    type: "image" as const,
    alt: "x",
  });
  validateManifest({
    version: 1,
    items: [item("room-single"), item("room-double"), item("room-triple"), item("gallery")],
  });
  assert.throws(() => validateManifest({ version: 1, items: [item("gallery")] }));
});

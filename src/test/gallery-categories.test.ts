import { describe, expect, it } from "vitest";
import {
  galleryCategoryLabel,
  groupGalleryItems,
  isGalleryItemPublic,
  moveOrdered,
  slugifyGalleryCategory,
  sortGalleryItemsForDisplay,
} from "@/lib/gallery-categories";
import { MEDIA_SLOTS, resolveMedia, resolveMediaItems } from "@/lib/media";
import { seedData } from "@/lib/store";
import type { GalleryCategory, GalleryItem } from "@/lib/types";

const L = (en: string, ar = "") => ({ en, ar, fr: "", de: "", it: "", es: "", ru: "" });

const category = (overrides: Partial<GalleryCategory>): GalleryCategory => ({
  id: "cat-rooms",
  slug: "rooms",
  name: L("Rooms", "الغرف"),
  description: L(""),
  active: true,
  order: 2,
  ...overrides,
});

const item = (overrides: Partial<GalleryItem>): GalleryItem => ({
  id: "item-1",
  url: "https://example.invalid/photo.jpg",
  type: "image",
  categoryId: "cat-rooms",
  category: "rooms",
  caption: L("Photo"),
  alt: "Photo",
  visible: true,
  order: 1,
  isPlaceholder: false,
  ...overrides,
});

describe("gallery category slugs", () => {
  it("slugifies owner labels like the API and migration", () => {
    expect(slugifyGalleryCategory("  Salt Lakes & Springs! ")).toBe("salt-lakes-springs");
    expect(slugifyGalleryCategory("about--story")).toBe("about-story");
    expect(slugifyGalleryCategory("الغرف")).toBe("");
    expect(slugifyGalleryCategory("a".repeat(80))).toHaveLength(60);
  });

  it("never renders a blank category label", () => {
    const rooms = category({});
    expect(galleryCategoryLabel(rooms, "ar")).toBe("الغرف");
    expect(galleryCategoryLabel(rooms, "fr")).toBe("Chambres");
    expect(galleryCategoryLabel(category({ name: L(""), slug: "salt-lakes" }), "en")).toBe(
      "salt lakes",
    );
  });
});

describe("website gallery grouping", () => {
  const grounds = category({
    id: "cat-grounds",
    slug: "grounds",
    name: L("Grounds"),
    order: 1,
  });
  const rooms = category({});
  const hidden = category({
    id: "cat-hidden",
    slug: "hidden",
    name: L("Hidden"),
    active: false,
    order: 0,
  });
  const empty = category({ id: "cat-empty", slug: "empty", name: L("Empty"), order: 3 });
  const categories = [rooms, hidden, empty, grounds];

  it("groups by active dashboard categories in order, uncategorized last", () => {
    const groups = groupGalleryItems(categories, [
      item({ id: "room-b", order: 2 }),
      item({ id: "loose", categoryId: null, category: "", order: 1 }),
      item({ id: "ground-a", categoryId: "cat-grounds", category: "grounds", order: 5 }),
      item({ id: "room-a", order: 1 }),
      item({ id: "secret", categoryId: "cat-hidden", category: "hidden", order: 1 }),
      item({ id: "invisible", visible: false, order: 0 }),
    ]);
    expect(groups.map((group) => group.category?.slug ?? null)).toEqual(["grounds", "rooms", null]);
    expect(groups[1]?.items.map((entry) => entry.id)).toEqual(["room-a", "room-b"]);
    expect(groups[2]?.items.map((entry) => entry.id)).toEqual(["loose"]);
  });

  it("resolves legacy slug-only items into their category", () => {
    const groups = groupGalleryItems(categories, [
      item({ id: "legacy", categoryId: null, category: "grounds" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.category?.slug).toBe("grounds");
  });

  it("hides inactive-category items from public sections and media slots", () => {
    const hero = category({
      id: "cat-hero",
      slug: "hero",
      name: L("Main image"),
      active: false,
      order: 0,
    });
    const heroItem = item({ id: "hero-1", categoryId: "cat-hero", category: "hero" });
    expect(isGalleryItemPublic([hero], heroItem)).toBe(false);
    const data = { ...seedData(), gallery: [heroItem], galleryCategories: [hero] };
    expect(resolveMedia(data, MEDIA_SLOTS.hero)).toBeUndefined();
    const activeData = {
      ...data,
      galleryCategories: [{ ...hero, active: true }],
    };
    expect(resolveMedia(activeData, MEDIA_SLOTS.hero)?.id).toBe("hero-1");
  });

  it("keeps landmark slot photos out of public gallery and localizes known labels", () => {
    const landmark = category({
      id: "cat-shali",
      slug: "destination-shali",
      name: L("Shali Fortress"),
      order: 0,
    });
    const experience = category({
      id: "cat-exp",
      slug: "experience",
      name: L("Experience"),
      order: 1,
    });
    expect(
      groupGalleryItems(
        [landmark, experience],
        [
          item({ id: "landmark", categoryId: "cat-shali", category: "destination-shali" }),
          item({ id: "video", categoryId: "cat-exp", category: "experience", type: "video" }),
        ],
      ).flatMap((g) => g.items.map((i) => i.id)),
    ).toEqual(["video"]);
    expect(galleryCategoryLabel(experience, "ar")).toBe("التجربة");
    const data = {
      ...seedData(),
      gallery: [item({ id: "landmark", categoryId: "cat-shali", category: "destination-shali" })],
      galleryCategories: [landmark],
    };
    expect(resolveMedia(data, "destination-shali")?.id).toBe("landmark");
  });
  it("sorts mixed lists by category order then item order", () => {
    const sorted = sortGalleryItemsForDisplay(categories, [
      item({ id: "loose", categoryId: null, category: "", order: 0 }),
      item({ id: "room", order: 0 }),
      item({ id: "ground", categoryId: "cat-grounds", category: "grounds", order: 9 }),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(["ground", "room", "loose"]);
  });
});

describe("dashboard ordering", () => {
  it("moves and renumbers densely, refusing moves past the ends", () => {
    const list = [
      { id: "a", order: 10 },
      { id: "b", order: 20 },
      { id: "c", order: 30 },
    ];
    expect(moveOrdered(list, "c", -1)).toEqual([
      { id: "a", order: 1 },
      { id: "c", order: 2 },
      { id: "b", order: 3 },
    ]);
    expect(moveOrdered(list, "a", -1)).toBe(list);
    expect(moveOrdered(list, "missing", 1)).toBe(list);
  });
});

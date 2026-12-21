import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const gallery = readFileSync("src/routes/_authenticated/admin.gallery.tsx", "utf8");
const categoryList = gallery.slice(
  gallery.indexOf('<ol className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">'),
  gallery.indexOf("</ol>"),
);

describe("gallery editorial media library", () => {
  it("uses a compact header with counts, export and item creation", () => {
    expect(gallery).toContain("<header");
    expect(gallery).toContain("size-11");
    expect(gallery).toContain('dc("galleryCategories")} · {categories.length}');
    expect(gallery).toContain('dc("galleryItems")} · {items.length}');
    expect(gallery).toContain('section="gallery"');
    expect(gallery).toContain('filename="siwa-palace-gallery"');
    expect(gallery).toContain("onClick={() => openNewItem()}");
    expect(gallery).toContain("rows: categories.map");
    expect(gallery).toContain("rows: items.map");
  });

  it("keeps category counts and management reachable in the category strip", () => {
    expect(categoryList).toContain("itemCountLabel(itemsIn(category.id).length)");
    expect(categoryList).toContain("moveCategory(category.id, -1)");
    expect(categoryList).toContain("moveCategory(category.id, 1)");
    expect(categoryList).toContain("aria-pressed={category.active}");
    expect(categoryList).toContain('"gallery-category-active"');
    expect(categoryList).toContain("setEditingCategory(structuredClone(category))");
    // Category deletion lives inside the edit modal, not on the card.
    expect(categoryList).not.toContain("setCategoryToDelete");
    expect(gallery).toContain("setCategoryToDelete(");
    expect(gallery).toContain("categories.find((c) => c.id === editingCategory.id)");
    expect(categoryList).toContain('title={`${dc("galleryCategorySlug")}: ${category.slug}`}');
    expect(categoryList).not.toContain('className="font-mono"');
    expect(gallery).toContain("onClick={openNewCategory}");
    expect(gallery).toContain('"gallery-category-delete"');
  });

  it("renders image-first masonry cards with overlay caption, status and order", () => {
    expect(gallery).toContain("columns-1 gap-4 sm:columns-2 xl:columns-3 2xl:columns-4");
    expect(gallery).toContain("break-inside-avoid");
    expect(gallery).toContain("aspect-[4/5]");
    expect(gallery).toContain("aspect-[4/3]");
    expect(gallery).toContain("aspect-[3/4]");
    expect(gallery).toContain("bg-gradient-to-t from-ink/85");
    expect(gallery).toContain("text-ink-foreground");
    expect(gallery).toContain("gallery-item-${g.id}-caption");
    expect(gallery).toContain("#{index + 1}");
    expect(gallery).toContain('g.visible ? t("admin.visible") : dc("hideItem")');
    expect(gallery).toContain('t("common.placeholderPhoto")');
  });

  it("keeps assignment and item actions visible without hover", () => {
    expect(gallery).not.toContain("opacity-0");
    expect(gallery).toContain("group-hover:bg-secondary/50");
    expect(gallery).toContain("group-focus-within:bg-secondary/50");
    expect(gallery).toContain('dc("galleryCategoryAssign")');
    expect(gallery).toContain("assignItem(x, e.target.value || null)");
    expect(gallery).toContain('"gallery-assign-category"');
    expect(gallery).toContain("moveItem(group.items, g.id, -1)");
    expect(gallery).toContain("moveItem(group.items, g.id, 1)");
    expect(gallery).toContain("aria-pressed={g.visible}");
    expect(gallery).toContain('"gallery-visibility"');
    expect(gallery).toContain("onClick={() => openEditItem(g)}");
    expect(gallery).toContain("onClick={() => setToDelete(g)}");
    expect(gallery).toContain('"gallery-delete"');
    expect(gallery.match(/min-h-11/g)?.length ?? 0).toBeGreaterThan(10);
  });

  it("splits categories, photos and featured & hidden into sub-tabs", () => {
    expect(gallery).toContain('import { SubTabs, useSubTab } from "@/components/admin/SubTabs"');
    expect(gallery).toContain('useSubTab<"categories" | "photos" | "visibility">("photos")');
    expect(gallery).toContain('{ id: "categories", label: dc("galleryCategories")');
    expect(gallery).toContain('{ id: "photos", label: dc("galleryItems")');
    expect(gallery).toContain('{ id: "visibility", label: dc("galleryFeaturedHidden") }');
    expect(gallery).toContain('{tab === "categories" && (');
    expect(gallery).toContain('{tab !== "categories" && (');
    expect(gallery).toContain("items.filter((item) => item.visible)");
    expect(gallery).toContain("items.filter((item) => !item.visible)");
  });

  it("stays responsive, theme-aware and RTL-safe", () => {
    expect(gallery).toContain("start-0");
    expect(gallery).toContain("bg-card");
    expect(gallery).toContain("text-muted-foreground");
    expect(gallery).toContain("focus-within:ring-4");
    expect(gallery).toContain("motion-reduce:transition-none");
    expect(gallery).toContain("sm:px-6");
    expect(gallery).toContain("xl:columns-3");
  });
});

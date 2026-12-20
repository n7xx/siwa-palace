import { pick, type SiteLang } from "./i18n";
import { isExtraLang, tx } from "./locales";
import type { GalleryCategory, GalleryItem } from "./types";

/**
 * Gallery category rules shared by the dashboard and the website gallery.
 * Categories are dashboard-managed records (localized name/description,
 * stable slug, ordering, active flag); gallery items reference one by id.
 * The website groups and filters owner photographs in exactly this
 * structure: active categories in dashboard order, items in item order,
 * uncategorized photographs last.
 */

export const GALLERY_CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Slugify an owner-entered label the same way the API does: lowercase,
 * non-alphanumeric runs become one hyphen, hyphens trimmed, capped at 60
 * characters. Returns "" when nothing slug-able remains; the API then
 * derives a deterministic hash slug at creation.
 */
export function slugifyGalleryCategory(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** Dashboard order: explicit order first, id as the stable tiebreak. */
export function sortGalleryCategories(categories: GalleryCategory[]): GalleryCategory[] {
  return [...categories].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * Category label for navigation. Unlike editorial copy, a filter button or
 * group heading must never render blank, so a missing translation falls
 * back to English, then any entered language, then the humanized slug.
 */
const KNOWN_CATEGORY_LABELS: Record<string, Partial<Record<string, string>>> = {
  hero: {
    en: "Main image",
    ar: "الصورة الرئيسية",
    fr: "Image principale",
    de: "Hauptbild",
    it: "Immagine principale",
    es: "Imagen principal",
    ru: "Главное изображение",
  },
  experience: {
    en: "Experience",
    ar: "التجربة",
    fr: "Expérience",
    de: "Erlebnis",
    it: "Esperienza",
    es: "Experiencia",
    ru: "Впечатления",
  },
  "about-story": {
    en: "About the hotel",
    ar: "عن الفندق",
    fr: "À propos de l’hôtel",
    de: "Über das Hotel",
    it: "Chi siamo",
    es: "Sobre el hotel",
    ru: "Об отеле",
  },
  architecture: {
    en: "Architecture",
    ar: "العمارة",
    fr: "Architecture",
    de: "Architektur",
    it: "Architettura",
    es: "Arquitectura",
    ru: "Архитектура",
  },
  rooms: {
    en: "Rooms",
    ar: "الغرف",
    fr: "Chambres",
    de: "Zimmer",
    it: "Camere",
    es: "Habitaciones",
    ru: "Номера",
  },
  grounds: {
    en: "Grounds",
    ar: "محيط الفندق",
    fr: "Extérieurs",
    de: "Außenbereich",
    it: "Esterni",
    es: "Exteriores",
    ru: "Территория",
  },
  surroundings: {
    en: "Surroundings",
    ar: "المنطقة المحيطة",
    fr: "Environs",
    de: "Umgebung",
    it: "Dintorni",
    es: "Alrededores",
    ru: "Окрестности",
  },
  "destination-trip": {
    en: "Trip programme",
    ar: "برنامج الرحلة",
    fr: "Programme du voyage",
    de: "Reiseprogramm",
    it: "Programma del viaggio",
    es: "Programa del viaje",
    ru: "Программа поездки",
  },
};
export function isInternalMediaSlotSlug(slug: string): boolean {
  return slug.startsWith("destination-") || slug.startsWith("home-");
}
export function galleryCategoryLabel(category: GalleryCategory, lang: SiteLang): string {
  const entered = pick(category.name, lang);
  if (entered) return entered;
  const known = KNOWN_CATEGORY_LABELS[category.slug];
  if (known?.[lang]) return known[lang]!;
  if (known?.["en"] && isExtraLang(lang)) return tx(lang, known["en"]!);
  return (
    category.name.en?.trim() ||
    Object.values(category.name)
      .find((value) => value?.trim())
      ?.trim() ||
    category.slug.replace(/-/g, " ")
  );
}

/**
 * The category an item belongs to. Assignment is by id; the legacy slug is
 * only a fallback for payloads that predate category ids (or listing-seed
 * rows), never an override of an explicit assignment.
 */
export function galleryItemCategory(
  categories: GalleryCategory[],
  item: GalleryItem,
): GalleryCategory | null {
  if (item.categoryId) return categories.find((c) => c.id === item.categoryId) ?? null;
  if (item.category) return categories.find((c) => c.slug === item.category) ?? null;
  return null;
}

/**
 * Whether an item may appear on the public website: visible, and either
 * uncategorized or assigned to an active category. The public API already
 * excludes inactive-category items; this keeps admin sessions (whose model
 * holds every row) from leaking them into website sections.
 */
export function isGalleryItemPublic(categories: GalleryCategory[], item: GalleryItem): boolean {
  if (!item.visible) return false;
  const category = galleryItemCategory(categories, item);
  if (category) return category.active;
  // An id that resolves to no known category (deleted elsewhere, stale
  // payload) is treated as uncategorized rather than hidden.
  return true;
}

/** Category order rank for sorting mixed item lists; uncategorized last. */
export function galleryCategoryRank(categories: GalleryCategory[], item: GalleryItem): number {
  const category = galleryItemCategory(categories, item);
  return category ? category.order : Number.MAX_SAFE_INTEGER;
}

/** Sort items the way the website shows them: category order, then item order. */
export function sortGalleryItemsForDisplay(
  categories: GalleryCategory[],
  items: GalleryItem[],
): GalleryItem[] {
  return [...items].sort(
    (a, b) =>
      galleryCategoryRank(categories, a) - galleryCategoryRank(categories, b) ||
      a.order - b.order ||
      a.id.localeCompare(b.id),
  );
}

export interface GalleryGroup {
  /** Null for the trailing uncategorized group. */
  category: GalleryCategory | null;
  items: GalleryItem[];
}

/**
 * Group public items by active category in dashboard order. Empty
 * categories produce no group (a public filter must lead somewhere), items
 * in inactive categories are excluded, and uncategorized items form one
 * trailing group.
 */
export function groupGalleryItems(
  categories: GalleryCategory[],
  items: GalleryItem[],
): GalleryGroup[] {
  const active = sortGalleryCategories(
    categories.filter((c) => c.active && !isInternalMediaSlotSlug(c.slug)),
  );
  const groups: GalleryGroup[] = active.map((category) => ({ category, items: [] }));
  const byId = new Map(groups.map((group) => [group.category?.id, group]));
  const uncategorized: GalleryItem[] = [];
  for (const item of items) {
    if (!isGalleryItemPublic(categories, item)) continue;
    const category = galleryItemCategory(categories, item);
    if (category && isInternalMediaSlotSlug(category.slug)) continue;
    if (!category && item.category && isInternalMediaSlotSlug(item.category)) continue;
    const group = category ? byId.get(category.id) : undefined;
    if (group) group.items.push(item);
    else uncategorized.push(item);
  }
  const result = groups
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    }));
  if (uncategorized.length > 0) {
    result.push({
      category: null,
      items: uncategorized.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    });
  }
  return result;
}

/**
 * Move one record within its ordered list and renumber orders from 1, so
 * ordering stays dense and unambiguous after every dashboard reorder.
 */
export function moveOrdered<T extends { id: string; order: number }>(
  list: T[],
  id: string,
  direction: -1 | 1,
): T[] {
  const sorted = [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const index = sorted.findIndex((entry) => entry.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= sorted.length) return list;
  const current = sorted[index];
  const other = sorted[target];
  if (!current || !other) return list;
  sorted[index] = other;
  sorted[target] = current;
  return sorted.map((entry, position) => ({ ...entry, order: position + 1 }));
}

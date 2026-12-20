import type { BookingData } from "./booking/types";
import type { StoreData } from "./types";
import { canonicalRoomCategories } from "./room-categories";

export const LISTING_SEED_TABLES = [
  "room_categories",
  "site_content",
  "faqs",
  "gallery_categories",
  "gallery_items",
  "site_settings",
  "booking_settings",
] as const;

export type ListingSeedTable = (typeof LISTING_SEED_TABLES)[number];

/**
 * The listing seed is a one-time import into an empty database. Refusing to
 * run when any target table already has rows prevents a manual rerun from
 * silently resurrecting gallery/category records the owner deleted, because
 * ignoreDuplicates upserts cannot distinguish "never seeded" from "seeded
 * and later deleted". An explicit opt-in is required to override, with the
 * understanding that missing seeded rows may be recreated; existing rows are
 * never overwritten or deleted either way.
 */
export function assertListingSeedAllowed(
  existingCounts: Partial<Record<ListingSeedTable, number>>,
  allowExisting: boolean,
): void {
  const populated = LISTING_SEED_TABLES.filter((table) => (existingCounts[table] ?? 0) > 0);
  if (populated.length > 0 && !allowExisting) {
    throw new Error(
      `Refusing to seed: ${populated.join(", ")} already contain rows. ` +
        "Re-running could resurrect records the owner deleted. " +
        "Set SEED_LISTING_ALLOW_EXISTING=1 only if recreating missing seeded rows is intended.",
    );
  }
}

export function listingSeedAllowExisting(value: string | undefined): boolean {
  return value === "1";
}

/** Row payloads for the one-time listing seed; placeholder flags are factual. */
export function buildListingSeedRows(booking: BookingData, editorial: StoreData) {
  const s = editorial.settings;
  const b = booking.settings;
  // Categories the editorial model already carries, plus a deterministic
  // record for any legacy slug its gallery items still reference, so seeded
  // items are assigned by id exactly like dashboard-managed ones.
  const categories = [...editorial.galleryCategories];
  for (const item of editorial.gallery) {
    if (
      item.category &&
      !categories.some((c) => c.id === item.categoryId || c.slug === item.category)
    ) {
      categories.push({
        id: `gallery-category-${item.category}`,
        slug: item.category,
        name: { en: item.category, ar: "", fr: "", de: "", it: "", es: "", ru: "" },
        description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
        active: true,
        order: categories.length + 1,
      });
    }
  }
  const categoryIdFor = (slug: string, categoryId: string | null) =>
    categories.find((c) => c.id === categoryId)?.id ??
    categories.find((c) => c.slug === slug)?.id ??
    null;
  return {
    room_categories: canonicalRoomCategories(booking.categories).map((c, i) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      max_occupancy: c.maxOccupancy,
      min_occupancy: c.minOccupancy ?? (c.maxOccupancy === 3 ? 2 : 1),
      beds: c.beds,
      amenities: c.amenities,
      photos: c.photos,
      active: c.active,
      archived: false,
      sort_order: i,
    })),
    site_content: editorial.content.map((c, i) => ({
      id: c.id,
      key: c.key,
      title: c.title,
      body: c.body,
      status: c.status,
      sort_order: i,
    })),
    faqs: editorial.faqs.map((f, i) => ({
      id: f.id,
      question: f.question,
      answer: f.answer,
      status: f.status,
      sort_order: i,
    })),
    gallery_categories: categories.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      active: c.active,
      sort_order: c.order,
    })),
    gallery_items: editorial.gallery.map((g) => ({
      id: g.id,
      url: g.url,
      type: g.type,
      category_id: categoryIdFor(g.category, g.categoryId),
      category: g.category,
      caption: g.caption,
      alt: g.alt,
      visible: g.visible,
      sort_order: g.order,
      is_placeholder: g.isPlaceholder,
    })),
    site_settings: [
      {
        id: true,
        deposit_percent: s.depositPercent,
        children_enabled: s.childrenEnabled,
        max_occupancy_per_room: s.maxOccupancyPerRoom,
        contact_address: s.contact.address,
        contact_map_url: s.contact.mapUrl,
        cancellation_policy: s.cancellationPolicy,
      },
    ],
    booking_settings: [
      {
        id: true,
        tax_percent: b.taxPercent,
        service_fee_minor: b.serviceFeeMinor,
        hold_minutes: b.holdMinutes,
        check_in_time: b.checkInTime,
        check_out_time: b.checkOutTime,
        contact_email: b.contactEmail,
        contact_phone: b.contactPhone,
      },
    ],
  } satisfies Record<ListingSeedTable, Record<string, unknown>[]>;
}

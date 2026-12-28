import { apiJson } from "./client";
import { HOTEL_FACTS } from "@/lib/seo-facts";
import { apiPublicAvailability } from "./contracts-core";
import {
  invalidResponse,
  isRecord,
  l7,
  num,
  requiredStr,
  rows,
  str,
  strArray,
} from "./data-helpers";
import type { BookingData, PhysicalRoom, RatePlan, RoomCategory } from "@/lib/booking/types";
import { emptyBookingData } from "@/lib/booking/seed";
import { addCalendarDays, todayISO } from "@/lib/booking/engine";
import type { GalleryCategory, GalleryItem, Settings, StoreData } from "@/lib/types";
import {
  classifyPersistedMedia,
  normalizeLegacyMediaUrl,
  PLACEHOLDER_CAPTION,
} from "@/lib/legacy-media";

/**
 * Maps the independent backend's public projections onto the app's
 * existing StoreData/BookingData shapes, so pages keep one model.
 *
 * Visitor availability comes from GET /api/public/availability
 * (per-night sellable counts, 365-night window matching the engine's
 * booking horizon). The engine model needs physical rooms plus
 * occupancy, so rooms are synthesized at the window's maximum sellable
 * count and each night's shortfall becomes an anonymous occupancy stub:
 * category availability is then exact for every night in the window,
 * including nights after a long booking that covers the first months.
 * Beyond the 365-night window availability may overstate; the server
 * re-checks every quote/creation, so a booking can never be sold on
 * stale counts.
 */

export function defaultApiSiteSettings(): Settings {
  return {
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: HOTEL_FACTS.telephone, email: "", address: "", mapUrl: "" },
    checkInTime: "14:00",
    checkOutTime: "12:00",
    cancellationPolicy: l7(null),
  };
}

function toGallery(row: Record<string, unknown>): GalleryItem {
  const id = requiredStr(row, "id");
  const media = classifyPersistedMedia(str(row, "url"), row["is_placeholder"] === true, id);
  const caption = l7(row["caption"]);
  const honestCaption =
    media.isPlaceholder && caption.en === "Hotel photographs"
      ? { ...PLACEHOLDER_CAPTION }
      : caption;
  return {
    id,
    url: media.url,
    displayUrl: media.url,
    srcSet: typeof row["srcSet"] === "string" ? row["srcSet"] : undefined,
    type: row["type"] === "video" ? "video" : "image",
    categoryId: typeof row["category_id"] === "string" ? row["category_id"] : null,
    category: str(row, "category_slug") || str(row, "category"),
    caption: honestCaption,
    alt:
      media.isPlaceholder && str(row, "alt") === "Hotel photographs"
        ? PLACEHOLDER_CAPTION.en
        : str(row, "alt"),
    visible: true,
    order: num(row, "sort_order"),
    isPlaceholder: media.isPlaceholder,
  };
}

function toGalleryCategory(row: Record<string, unknown>): GalleryCategory {
  return {
    id: requiredStr(row, "id"),
    slug: str(row, "slug"),
    name: l7(row["name"]),
    description: l7(row["description"]),
    // The public projection only carries active categories.
    active: true,
    order: num(row, "sort_order"),
  };
}

/** Public website content: published blocks/FAQs, visible gallery, display settings. */
export async function fetchApiSiteData(): Promise<StoreData> {
  return parseApiSiteData(await apiJson<unknown>("/public/site"));
}

export function parseApiSiteData(value: unknown): StoreData {
  if (!isRecord(value)) throw invalidResponse();
  const settingsRow = isRecord(value["settings"]) ? value["settings"] : null;
  const defaults = defaultApiSiteSettings();
  const settings: Settings = settingsRow
    ? {
        ...defaults,
        depositPercent: num(settingsRow, "deposit_percent"),
        childrenEnabled: settingsRow["children_enabled"] !== false,
        maxOccupancyPerRoom: num(settingsRow, "max_occupancy_per_room") || 3,
        contact: {
          ...defaults.contact,
          // Phone/email are owner-entered in admin settings and exposed
          // by /public/site; the footer and contact page read them from
          // here, so they no longer depend on the booking-rooms fetch.
          phone: str(settingsRow, "contact_phone") || HOTEL_FACTS.telephone,
          email: str(settingsRow, "contact_email"),
          address: str(settingsRow, "contact_address"),
          mapUrl: str(settingsRow, "contact_map_url"),
        },
        cancellationPolicy: l7(settingsRow["cancellation_policy"]),
      }
    : defaults;
  return {
    version: 4,
    rooms: [],
    bookings: [],
    content: rows(value, "content").map((row) => ({
      // The public projection keys content by `key` and exposes no id.
      id: requiredStr(row, "key"),
      key: requiredStr(row, "key"),
      title: l7(row["title"]),
      body: l7(row["body"]),
      status: "published" as const,
    })),
    faqs: rows(value, "faqs").map((row) => ({
      id: requiredStr(row, "id"),
      question: l7(row["question"]),
      answer: l7(row["answer"]),
      status: "published" as const,
    })),
    gallery: rows(value, "gallery").map(toGallery),
    // Tolerate a pre-0025 backend during a rolling deploy: no category
    // records yet means every photograph renders uncategorized, not a
    // broken website.
    galleryCategories: Array.isArray(value["galleryCategories"])
      ? rows(value, "galleryCategories").map(toGalleryCategory)
      : [],
    settings,
  };
}

function toPhysicalRoom(row: Record<string, unknown>): PhysicalRoom {
  return {
    id: requiredStr(row, "id"),
    categoryId: requiredStr(row, "category_id"),
    label: str(row, "label"),
    description: l7(row["description"]),
    amenities: strArray(row, "amenities"),
    photos: strArray(row, "photos").map((url) => normalizeLegacyMediaUrl(url)),
    photoAlts: strArray(row, "photo_alts"),
    beds: str(row, "beds"),
    sizeSqm:
      row["size_sqm"] === null || row["size_sqm"] === undefined ? null : num(row, "size_sqm"),
    floorLabel: str(row, "floor_label"),
    viewLabel: str(row, "view_label"),
    active: true,
    status: "in_service",
    notes: "",
  };
}

function toCategory(row: Record<string, unknown>): RoomCategory {
  return {
    id: requiredStr(row, "id"),
    name: l7(row["name"]),
    description: l7(row["description"]),
    maxOccupancy: num(row, "max_occupancy"),
    minOccupancy: num(row, "min_occupancy") || (num(row, "max_occupancy") === 3 ? 2 : 1),
    beds: str(row, "beds"),
    amenities: strArray(row, "amenities"),
    photos: strArray(row, "photos").map((url) => normalizeLegacyMediaUrl(url)),
    depositPercent: num(row, "deposit_percent"),
    discountPercent: num(row, "discount_percent"),
    discountStartDate:
      typeof row["discount_start_date"] === "string"
        ? row["discount_start_date"].slice(0, 10)
        : null,
    discountEndDate:
      typeof row["discount_end_date"] === "string" ? row["discount_end_date"].slice(0, 10) : null,
    active: true,
    archived: row["archived"] === true,
    publicRooms: Array.isArray(row["rooms"])
      ? row["rooms"].filter(isRecord).map(toPhysicalRoom)
      : [],
    // The public projection excludes test rows; map the flag anyway so a
    // leaked row is still filtered by the public pages.
    isTest: row["is_test"] === true,
  };
}

function toRate(row: Record<string, unknown>): RatePlan {
  return {
    id: requiredStr(row, "id"),
    categoryId: requiredStr(row, "category_id"),
    name: l7(row["name"]),
    nightlyRateMinor: num(row, "nightly_rate_minor"),
    pricingMode: row["pricing_mode"] === "per_person" ? "per_person" : "room",
    perPersonRateMinor: num(row, "per_person_rate_minor"),
    occupancyRates: (row["occupancy_rates"] &&
    typeof row["occupancy_rates"] === "object" &&
    !Array.isArray(row["occupancy_rates"])
      ? row["occupancy_rates"]
      : {}) as NonNullable<RatePlan["occupancyRates"]>,
    cancellation: row["cancellation"] === "non_refundable" ? "non_refundable" : "flexible",
    payment:
      row["payment"] === "deposit" || row["payment"] === "full_prepay"
        ? row["payment"]
        : "pay_at_property",
    depositPercent: num(row, "deposit_percent"),
    active: true,
    isTest: row["is_test"] === true,
    minNights: num(row, "min_nights") || 1,
    maxNights: num(row, "max_nights") || 60,
    seasonalRates: Array.isArray(row["seasonal_rates"])
      ? (row["seasonal_rates"] as NonNullable<RatePlan["seasonalRates"]>)
      : [],
  };
}

/**
 * Booking data from the API. Visitors get public categories/rates,
 * booking settings and synthesized availability (see header). Staff
 * additionally get real reservations and blocks; admins get the full
 * catalog, rooms, payments, settings and audit (admin-data.ts).
 */
export async function fetchApiBookingData(staff: boolean, admin = false): Promise<BookingData> {
  const value = await apiJson<unknown>("/public/rooms");
  return parseApiBookingData(value, staff, admin);
}

async function parseApiBookingData(
  value: unknown,
  staff: boolean,
  admin = false,
): Promise<BookingData> {
  if (!isRecord(value)) throw invalidResponse();
  const categoryRows = rows(value, "categories");
  const categories = categoryRows.map(toCategory);
  const ratePlans = categoryRows.flatMap((row) =>
    Array.isArray(row["ratePlans"])
      ? row["ratePlans"].map((plan) => {
          if (!isRecord(plan)) throw invalidResponse();
          return toRate(plan);
        })
      : [],
  );
  const base: BookingData = { ...emptyBookingData(), categories, ratePlans };
  const bookingSettings = isRecord(value["bookingSettings"]) ? value["bookingSettings"] : null;
  if (bookingSettings) {
    base.settings = {
      ...base.settings,
      taxPercent: num(bookingSettings, "tax_percent"),
      serviceFeeMinor: num(bookingSettings, "service_fee_minor"),
      holdMinutes: num(bookingSettings, "hold_minutes") || base.settings.holdMinutes,
      offlinePendingHoldHours:
        num(bookingSettings, "offline_pending_hold_hours") || base.settings.offlinePendingHoldHours,
      checkInTime: str(bookingSettings, "check_in_time") || base.settings.checkInTime,
      checkOutTime: str(bookingSettings, "check_out_time") || base.settings.checkOutTime,
      contactEmail: str(bookingSettings, "contact_email"),
      contactPhone: str(bookingSettings, "contact_phone"),
    };
  }
  if (staff) {
    // Dynamic import: staff data and its reservation mappers load only for staff.
    const { fetchApiStaffBookingData } = await import("./admin-data");
    return fetchApiStaffBookingData(base, admin);
  }
  const today = todayISO();
  const windowEnd = addCalendarDays(today, 365);
  // Fail closed: a failed availability read must never present rooms as
  // bookable. Null marks every category sold out for the whole window
  // (listing stays visible, booking search shows unavailable) until a
  // later refresh succeeds; the server re-checks creation regardless.
  const availability = await apiPublicAvailability(today, windowEnd).catch(() => null);
  const availabilityByCategory = new Map(
    (availability ?? []).map((entry) => [entry.categoryId, entry]),
  );
  for (const categoryRow of categoryRows) {
    const categoryId = requiredStr(categoryRow, "id");
    const entry = availabilityByCategory.get(categoryId);
    const inventory = Math.max(0, Math.floor(num(categoryRow, "inventory")));
    const maxAvailable = entry
      ? entry.nights.reduce((max, night) => Math.max(max, night.available), 0)
      : 0;
    // Inventory is the sellable-room count from /public/rooms. It must
    // surface even when every night is sold out (maxAvailable = 0) or the
    // availability read fails; otherwise a real category disappears from
    // booking search instead of showing as unavailable for the dates.
    const total = Math.max(inventory, maxAvailable);
    for (let i = 0; i < total; i++) {
      base.rooms.push({
        id: `api-room-${categoryId}-${i}`,
        categoryId,
        label: "",
        active: true,
        status: "in_service",
      });
    }
    // Missing entry (failed read or partial response) = sold out nightly.
    const nights =
      entry?.nights ??
      Array.from({ length: 365 }, (_, i) => ({
        date: addCalendarDays(today, i),
        available: 0,
      }));
    for (const night of nights) {
      const occupied = total - night.available;
      if (occupied <= 0) continue;
      const nextDay = new Date(`${night.date}T00:00:00Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      base.reservations.push({
        id: `api-occupied-${categoryId}-${night.date}`,
        reference: "",
        categoryId,
        roomId: null,
        ratePlanId: "",
        checkIn: night.date,
        checkOut: nextDay.toISOString().slice(0, 10),
        nights: 1,
        rooms: occupied,
        adults: 1,
        children: 0,
        guest: { name: "", email: "", phone: "", country: "", arrivalTime: "", requests: "" },
        status: "confirmed",
        price: {
          currency: "USD",
          nightly: [],
          subtotalMinor: 0,
          taxPercent: 0,
          taxMinor: 0,
          feesMinor: 0,
          totalMinor: 0,
          depositMinor: 0,
          balanceMinor: 0,
        },
        ratePlanSnapshot: { name: l7(null), cancellation: "flexible", payment: "pay_at_property" },
        createdAt: "",
        updatedAt: "",
        notes: "",
        assignedTo: null,
        source: "website",
      });
    }
  }
  return base;
}

/**
 * SSR seed from /public/rooms: categories, rates, settings and room
 * inventory counts only. Availability synthesis (365 nights) stays a
 * client refresh so the first HTML is not bloated; the server still
 * re-checks every quote and booking creation.
 */
export function parseApiPublicRoomsData(value: unknown): BookingData {
  if (!isRecord(value)) throw invalidResponse();
  const categoryRows = rows(value, "categories");
  const categories = categoryRows.map(toCategory);
  const ratePlans = categoryRows.flatMap((row) =>
    Array.isArray(row["ratePlans"])
      ? row["ratePlans"].map((plan) => {
          if (!isRecord(plan)) throw invalidResponse();
          return toRate(plan);
        })
      : [],
  );
  const base: BookingData = { ...emptyBookingData(), categories, ratePlans };
  const bookingSettings = isRecord(value["bookingSettings"]) ? value["bookingSettings"] : null;
  if (bookingSettings) {
    base.settings = {
      ...base.settings,
      taxPercent: num(bookingSettings, "tax_percent"),
      serviceFeeMinor: num(bookingSettings, "service_fee_minor"),
      holdMinutes: num(bookingSettings, "hold_minutes") || base.settings.holdMinutes,
      offlinePendingHoldHours:
        num(bookingSettings, "offline_pending_hold_hours") || base.settings.offlinePendingHoldHours,
      checkInTime: str(bookingSettings, "check_in_time") || base.settings.checkInTime,
      checkOutTime: str(bookingSettings, "check_out_time") || base.settings.checkOutTime,
      contactEmail: str(bookingSettings, "contact_email"),
      contactPhone: str(bookingSettings, "contact_phone"),
    };
  }
  for (const categoryRow of categoryRows) {
    const categoryId = requiredStr(categoryRow, "id");
    const inventory = Math.max(0, Math.floor(num(categoryRow, "inventory")));
    for (let i = 0; i < inventory; i++) {
      base.rooms.push({
        id: `api-room-${categoryId}-${i}`,
        categoryId,
        label: "",
        active: true,
        status: "in_service",
      });
    }
  }
  return base;
}

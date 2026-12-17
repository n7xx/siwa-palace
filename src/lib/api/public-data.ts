import { ApiError, apiJson } from "./client";
import {
  apiPublicAvailability,
  type ApiGuestReservationView,
  type ApiMyReservation,
} from "./contracts";
import { guestView, type GuestBookingView } from "@/lib/booking/guest-view";
import type {
  BookingData,
  L7,
  PriceBreakdown,
  RatePlan,
  Reservation,
  ReservationStatus,
  RoomCategory,
} from "@/lib/booking/types";
import { emptyBookingData } from "@/lib/booking/seed";
import type { Currency, GalleryItem, Settings, StoreData } from "@/lib/types";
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidResponse(): ApiError {
  return new ApiError(200, "API returned an unexpected response shape", "invalid_response");
}

function rows(value: unknown, key: string): Record<string, unknown>[] {
  if (!isRecord(value) || !Array.isArray(value[key])) throw invalidResponse();
  return value[key].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return row;
  });
}

function str(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : "";
}

function requiredStr(row: Record<string, unknown>, key: string): string {
  const value = str(row, key);
  if (!value) throw invalidResponse();
  return value;
}

function num(row: Record<string, unknown>, key: string): number {
  const value = Number(row[key]);
  return Number.isFinite(value) ? value : 0;
}

function strArray(row: Record<string, unknown>, key: string): string[] {
  const value = row[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

const l7 = (value: unknown): L7 => ({
  en: "",
  ar: "",
  fr: "",
  de: "",
  it: "",
  es: "",
  ru: "",
  ...(isRecord(value) ? (value as Record<string, string>) : {}),
});

export function defaultApiSiteSettings(): Settings {
  return {
    demoRates: { EGP: 1, USD: 0, EUR: 0, GBP: 0 },
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: "", email: "", address: "", mapUrl: "" },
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
    type: row["type"] === "video" ? "video" : "image",
    category: str(row, "category"),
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

/** Public website content: published blocks/FAQs, visible gallery, display settings. */
export async function fetchApiSiteData(): Promise<StoreData> {
  const value = await apiJson<unknown>("/public/site");
  if (!isRecord(value)) throw invalidResponse();
  const settingsRow = isRecord(value["settings"]) ? value["settings"] : null;
  const defaults = defaultApiSiteSettings();
  const rates = isRecord(settingsRow?.["display_rates"])
    ? (settingsRow["display_rates"] as Record<string, unknown>)
    : {};
  const settings: Settings = settingsRow
    ? {
        ...defaults,
        demoRates: {
          ...defaults.demoRates,
          ...(Object.fromEntries(
            Object.entries(rates).map(([k, v]) => [k, Number(v) || 0]),
          ) as Partial<Record<Currency, number>>),
        },
        depositPercent: num(settingsRow, "deposit_percent"),
        childrenEnabled: settingsRow["children_enabled"] !== false,
        maxOccupancyPerRoom: num(settingsRow, "max_occupancy_per_room") || 3,
        contact: {
          ...defaults.contact,
          address: str(settingsRow, "contact_address"),
          mapUrl: str(settingsRow, "contact_map_url"),
        },
        cancellationPolicy: l7(settingsRow["cancellation_policy"]),
      }
    : defaults;
  return {
    version: 3,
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
    settings,
  };
}

function toCategory(row: Record<string, unknown>): RoomCategory {
  return {
    id: requiredStr(row, "id"),
    name: l7(row["name"]),
    description: l7(row["description"]),
    maxOccupancy: num(row, "max_occupancy"),
    beds: str(row, "beds"),
    amenities: strArray(row, "amenities"),
    photos: strArray(row, "photos").map((url) => normalizeLegacyMediaUrl(url)),
    active: true,
  };
}

function toRate(row: Record<string, unknown>): RatePlan {
  return {
    id: requiredStr(row, "id"),
    categoryId: requiredStr(row, "category_id"),
    name: l7(row["name"]),
    nightlyRateMinor: num(row, "nightly_rate_minor"),
    cancellation: row["cancellation"] === "non_refundable" ? "non_refundable" : "flexible",
    payment:
      row["payment"] === "deposit" || row["payment"] === "full_prepay"
        ? row["payment"]
        : "pay_at_property",
    depositPercent: num(row, "deposit_percent"),
    active: true,
    minNights: num(row, "min_nights") || 1,
    maxNights: num(row, "max_nights") || 60,
    seasonalRates: Array.isArray(row["seasonal_rates"])
      ? (row["seasonal_rates"] as NonNullable<RatePlan["seasonalRates"]>)
      : [],
  };
}

const RESERVATION_STATUSES: ReservationStatus[] = [
  "pending",
  "awaiting_payment",
  "confirmed",
  "cancelled",
  "expired",
  "payment_failed",
  "refund_pending",
  "refunded",
];

function toPrice(value: unknown): PriceBreakdown {
  if (!isRecord(value)) throw invalidResponse();
  return value as unknown as PriceBreakdown;
}

function isoDate(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 10) : "";
}

/** Full staff reservation row (GET /api/admin/reservations) onto the app model. */
export function mapApiAdminReservation(row: Record<string, unknown>): Reservation {
  const status = RESERVATION_STATUSES.includes(row["status"] as ReservationStatus)
    ? (row["status"] as ReservationStatus)
    : "pending";
  const snapshot = isRecord(row["rate_plan_snapshot"]) ? row["rate_plan_snapshot"] : {};
  return {
    id: requiredStr(row, "id"),
    reference: str(row, "reference"),
    categoryId: str(row, "category_id"),
    roomId: typeof row["room_id"] === "string" ? row["room_id"] : null,
    ratePlanId: str(row, "rate_plan_id"),
    checkIn: isoDate(row["check_in"]),
    checkOut: isoDate(row["check_out"]),
    nights: num(row, "nights"),
    rooms: num(row, "rooms"),
    adults: num(row, "adults"),
    children: num(row, "children"),
    guest: {
      name: str(row, "guest_name"),
      email: str(row, "guest_email"),
      phone: str(row, "guest_phone"),
      country: str(row, "guest_country"),
      arrivalTime: str(row, "guest_arrival_time"),
      requests: str(row, "guest_requests"),
    },
    ...(typeof row["guest_user_id"] === "string" && row["guest_user_id"]
      ? { guestUserId: row["guest_user_id"] }
      : {}),
    status,
    price: toPrice(row["price"]),
    ratePlanSnapshot: {
      name: l7(snapshot["name"]),
      cancellation: snapshot["cancellation"] === "non_refundable" ? "non_refundable" : "flexible",
      payment:
        snapshot["payment"] === "deposit" || snapshot["payment"] === "full_prepay"
          ? snapshot["payment"]
          : "pay_at_property",
    },
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    notes: str(row, "notes"),
    assignedTo: typeof row["assigned_to"] === "string" ? row["assigned_to"] : null,
    source: row["source"] === "staff" ? "staff" : "website",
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
      checkInTime: str(bookingSettings, "check_in_time") || base.settings.checkInTime,
      checkOutTime: str(bookingSettings, "check_out_time") || base.settings.checkOutTime,
      contactEmail: str(bookingSettings, "contact_email"),
      contactPhone: str(bookingSettings, "contact_phone"),
    };
  }
  if (staff) {
    // Dynamic import: admin-data reuses mapApiAdminReservation from here.
    const { fetchApiStaffBookingData } = await import("./admin-data");
    return fetchApiStaffBookingData(base, admin);
  }
  const today = new Date().toISOString().slice(0, 10);
  const windowEnd = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  const availability = await apiPublicAvailability(today, windowEnd).catch(() => []);
  const availabilityByCategory = new Map(availability.map((entry) => [entry.categoryId, entry]));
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
    for (const night of entry?.nights ?? []) {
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
          currency: "EGP",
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

/** Lookup/cancel payload onto the existing guest booking view. */
export async function mapApiGuestView(view: ApiGuestReservationView): Promise<GuestBookingView> {
  const { mapApiPayment } = await import("./admin-data");
  return guestView(
    mapApiAdminReservation(view.reservation),
    view.payments.map(mapApiPayment),
    view.category,
  );
}

/**
 * A guest's own reservation from /api/me/reservations. The contract has
 * no guest details or category, but it does carry the real rate-plan
 * snapshot and a settled-payment summary, so balances are shown from
 * backend numbers rather than invented or hidden.
 */
export function mapApiMyReservation(row: ApiMyReservation, accountEmail: string): Reservation {
  const status = RESERVATION_STATUSES.includes(row.status as ReservationStatus)
    ? (row.status as ReservationStatus)
    : "pending";
  return {
    id: row.id,
    reference: row.reference,
    categoryId: row.category_id,
    roomId: null,
    ratePlanId: "",
    checkIn: row.check_in.slice(0, 10),
    checkOut: row.check_out.slice(0, 10),
    nights: row.nights,
    rooms: row.rooms,
    adults: row.adults,
    children: row.children,
    guest: { name: "", email: accountEmail, phone: "", country: "", arrivalTime: "", requests: "" },
    status,
    price: toPrice(row.price),
    ratePlanSnapshot: (() => {
      const snapshot = isRecord(row.rate_plan_snapshot) ? row.rate_plan_snapshot : {};
      return {
        name: l7(snapshot["name"]),
        cancellation:
          snapshot["cancellation"] === "non_refundable"
            ? ("non_refundable" as const)
            : ("flexible" as const),
        payment:
          snapshot["payment"] === "deposit" || snapshot["payment"] === "full_prepay"
            ? snapshot["payment"]
            : ("pay_at_property" as const),
      };
    })(),
    createdAt: row.created_at,
    updatedAt: row.created_at,
    notes: "",
    assignedTo: null,
    source: "website",
  };
}

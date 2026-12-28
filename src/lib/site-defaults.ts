// Pure defaults and error classification for the independent-API path.
// This module stays dependency-light because root providers import it on
// every public page.
import type { Settings } from "./types";
import { HOTEL_FACTS } from "./seo-facts";

export function defaultSiteSettings(): Settings {
  return {
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: HOTEL_FACTS.telephone, email: "", address: "", mapUrl: "" },
    checkInTime: "14:00",
    checkOutTime: "12:00",
    cancellationPolicy: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  };
}

/** Turns database refusals into short, translatable reasons. */
export function backendErrorKey(error: unknown): string {
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code) return code;
  }
  const m = error instanceof Error ? error.message : String(error);
  for (const k of [
    "duplicate_category_name",
    "duplicate_gallery_category_name",
    "duplicate_gallery_category_slug",
    "gallery_category_not_found",
    "gallery_category_slug_immutable",
    "duplicate_room_label",
    "inventory_block_overlap",
    "invalid_status_transition",
    "refund_exceeds_payment",
    "invalid_refund_source",
    "payment_immutable",
    "gateway_only",
    "room_category_mismatch",
    "room_blocked",
    "overlapping_seasons",
    "invalid_seasons",
    "physical_rooms_label_unique",
    "rate_plans_nights_order",
    "reservations_no_double_room",
    "assignee_not_staff",
    "last_admin",
    "violates foreign key",
    "row-level security",
  ])
    if (m.includes(k)) return k;
  return /^[a-z][a-z0-9_]+$/.test(m) ? m : "unknown";
}

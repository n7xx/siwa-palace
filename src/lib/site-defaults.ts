// Pure defaults and error classification for the independent-API path.
// This module stays dependency-light because root providers import it on
// every public page.
import type { Settings } from "./types";

export function defaultSiteSettings(): Settings {
  return {
    demoRates: { EGP: 1, USD: 0, EUR: 0, GBP: 0 },
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: "", email: "", address: "", mapUrl: "" },
    checkInTime: "14:00",
    checkOutTime: "12:00",
    cancellationPolicy: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  };
}

/** Turns database refusals into short, translatable reasons. */
export function backendErrorKey(error: unknown): string {
  const m = error instanceof Error ? error.message : String(error);
  for (const k of [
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
  return "unknown";
}

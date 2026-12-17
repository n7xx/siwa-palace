// Pure defaults and error classification shared by the independent-API
// path and the legacy Supabase repository.
//
// This module must stay free of any legacy-backend import: root
// providers import it on every public page, and pulling the legacy
// repository (row mappers for every table) into that chain costs every
// visitor that bundle even in independent-API mode, where the legacy
// repository is never called. The repository itself is loaded on
// demand, only on the legacy path.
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

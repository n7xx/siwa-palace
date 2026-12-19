import type { BookingData } from "./types";

export const BOOKING_SCHEMA_VERSION = 1;

/** Empty shape used before backend data loads. */
export function emptyBookingData(): BookingData {
  return {
    version: BOOKING_SCHEMA_VERSION,
    categories: [],
    rooms: [],
    ratePlans: [],
    blocks: [],
    reservations: [],
    payments: [],
    holds: [],
    settings: {
      baseCurrency: "USD",
      taxPercent: 14,
      serviceFeeMinor: 0,
      holdMinutes: 30,
      offlinePendingHoldHours: 24,
      checkInTime: "14:00",
      checkOutTime: "12:00",
      contactEmail: "",
      contactPhone: "",
    },
    audit: [],
  };
}

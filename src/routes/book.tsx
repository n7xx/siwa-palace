import { createFileRoute, Outlet } from "@tanstack/react-router";

export const BOOKING_LINK_LIMITS = {
  adults: 30,
  children: 10,
  guests: 30,
  rooms: 10,
  nights: 60,
} as const;

export interface BookSearch {
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  rooms?: number;
  /** Legacy deep-link params from room cards and the editorial search. */
  guests?: number;
  preference?: string;
  roomId?: string;
  /**
   * A supplied link value was impossible or out of range. Pages must show
   * the matching error instead of silently substituting a different stay.
   */
  invalidLink?: "dates" | "guests";
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Real calendar date only: 2026-02-31 must not reach the search form. */
function isRealISODate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function boundedInteger(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

export function validateBookSearch(s: Record<string, unknown>): BookSearch {
  const out: BookSearch = {};
  let invalidLink: BookSearch["invalidLink"];

  for (const key of ["checkIn", "checkOut"] as const) {
    if (s[key] === undefined) continue;
    if (typeof s[key] === "string" && isRealISODate(s[key])) out[key] = s[key];
    else invalidLink = "dates";
  }

  const counts = [
    ["adults", 1, BOOKING_LINK_LIMITS.adults],
    ["children", 0, BOOKING_LINK_LIMITS.children],
    ["rooms", 1, BOOKING_LINK_LIMITS.rooms],
    ["guests", 1, BOOKING_LINK_LIMITS.guests],
  ] as const;
  for (const [key, min, max] of counts) {
    if (s[key] === undefined) continue;
    const value = boundedInteger(s[key], min, max);
    if (value === undefined) invalidLink ??= "guests";
    else out[key] = value;
  }

  if (
    out.adults !== undefined &&
    out.children !== undefined &&
    out.adults + out.children > BOOKING_LINK_LIMITS.guests
  ) {
    invalidLink ??= "guests";
  }

  if (typeof s["preference"] === "string" && s["preference"].length <= 128)
    out.preference = s["preference"];
  if (typeof s["roomId"] === "string" && s["roomId"].length <= 128) out.roomId = s["roomId"];
  if (invalidLink) out.invalidLink = invalidLink;
  return out;
}

// Layout route: /book itself renders book.index.tsx; room/checkout/payment/
// confirmation are child routes and must render through this Outlet.
export const Route = createFileRoute("/book")({
  validateSearch: validateBookSearch,
  component: () => <Outlet />,
});

export interface CheckoutSearch {
  categoryId?: string;
  ratePlanId?: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  rooms?: number;
  invalidLink?: BookSearch["invalidLink"];
}

/** Checkout links use exactly the booking-link date and count rules. */
export function validateCheckoutSearch(s: Record<string, unknown>): CheckoutSearch {
  const stay = validateBookSearch(s);
  const out: CheckoutSearch = {
    ...(stay.checkIn ? { checkIn: stay.checkIn } : {}),
    ...(stay.checkOut ? { checkOut: stay.checkOut } : {}),
    ...(stay.adults !== undefined ? { adults: stay.adults } : {}),
    ...(stay.children !== undefined ? { children: stay.children } : {}),
    ...(stay.rooms !== undefined ? { rooms: stay.rooms } : {}),
    ...(stay.invalidLink ? { invalidLink: stay.invalidLink } : {}),
  };
  if (typeof s["categoryId"] === "string" && s["categoryId"].length <= 128)
    out.categoryId = s["categoryId"];
  if (typeof s["ratePlanId"] === "string" && s["ratePlanId"].length <= 128)
    out.ratePlanId = s["ratePlanId"];
  return out;
}

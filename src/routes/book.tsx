import { createFileRoute, Outlet } from "@tanstack/react-router";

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
  if (typeof s["checkIn"] === "string" && isRealISODate(s["checkIn"])) out.checkIn = s["checkIn"];
  if (typeof s["checkOut"] === "string" && isRealISODate(s["checkOut"]))
    out.checkOut = s["checkOut"];
  const adults = boundedInteger(s["adults"], 1, 30);
  if (adults !== undefined) out.adults = adults;
  const children = boundedInteger(s["children"], 0, 10);
  if (children !== undefined) out.children = children;
  const rooms = boundedInteger(s["rooms"], 1, 10);
  if (rooms !== undefined) out.rooms = rooms;
  const guests = boundedInteger(s["guests"], 1, 30);
  if (guests !== undefined) out.guests = guests;
  if (typeof s["preference"] === "string") out.preference = s["preference"];
  if (typeof s["roomId"] === "string") out.roomId = s["roomId"];
  return out;
}

// Layout route: /book itself renders book.index.tsx; room/checkout/payment/
// confirmation are child routes and must render through this Outlet.
export const Route = createFileRoute("/book")({
  validateSearch: validateBookSearch,
  component: () => <Outlet />,
});

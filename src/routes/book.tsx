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

export function validateBookSearch(s: Record<string, unknown>): BookSearch {
  const out: BookSearch = {};
  if (typeof s["checkIn"] === "string") out.checkIn = s["checkIn"];
  if (typeof s["checkOut"] === "string") out.checkOut = s["checkOut"];
  if (typeof s["adults"] === "number") out.adults = s["adults"];
  if (typeof s["children"] === "number") out.children = s["children"];
  if (typeof s["rooms"] === "number") out.rooms = s["rooms"];
  if (typeof s["guests"] === "number") out.guests = s["guests"];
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

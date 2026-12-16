import type { Reservation } from "./types";

export type HistoryFilter = "all" | "upcoming" | "history";
const terminalStatuses = new Set(["cancelled", "expired", "refund_pending", "refunded"]);

/** Bookings attributed to this account (the server returns only the caller's own). */
export function accountBookings(reservations: Reservation[], guestUserId: string): Reservation[] {
  if (!guestUserId) return [];
  return reservations
    .filter((reservation) => reservation.guestUserId === guestUserId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function isHistory(reservation: Reservation, today: string): boolean {
  return terminalStatuses.has(reservation.status) || reservation.checkOut <= today;
}
export function filterBookings(
  reservations: Reservation[],
  filter: HistoryFilter,
  today: string,
  search = "",
): Reservation[] {
  const term = search.trim().toLocaleLowerCase();
  return reservations.filter(
    (reservation) =>
      (filter === "all" || isHistory(reservation, today) === (filter === "history")) &&
      (!term || reservation.reference.toLocaleLowerCase().includes(term)),
  );
}

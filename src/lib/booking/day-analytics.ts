import { addCalendarDays } from "./engine";
import type { ISODate, Reservation, ReservationStatus } from "./types";

/**
 * Owner day analytics: how many bookings were created on a given calendar
 * day at the property (Africa/Cairo), whatever date the stay itself is for.
 * Pure functions over the reservations the dashboard already holds, so the
 * overview needs no extra request and stays live with realtime updates.
 */

const cairoDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar day (YYYY-MM-DD) an instant falls on in Africa/Cairo. */
export function cairoDateKey(instant: string): ISODate | null {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;
  return cairoDay.format(at) as ISODate;
}

export interface DayAnalytics {
  date: ISODate;
  /** Reservations created on this day, every status included. */
  created: Reservation[];
  createdCount: number;
  /** Created that day and still live (pending, awaiting payment, confirmed). */
  activeCount: number;
  cancelledCount: number;
  byStatus: Partial<Record<ReservationStatus, number>>;
  /** Gross booked value of the day's creations, minor units. */
  bookedValueMinor: number;
  /** Rooms sold across the day's creations. */
  roomsSold: number;
  /** Stays starting / ending on this day, any creation date. */
  arrivals: number;
  departures: number;
}

const ACTIVE: ReservationStatus[] = ["pending", "awaiting_payment", "confirmed"];

export function summarizeDay(reservations: Reservation[], date: ISODate): DayAnalytics {
  const created = reservations
    .filter((r) => cairoDateKey(r.createdAt) === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const byStatus: Partial<Record<ReservationStatus, number>> = {};
  for (const r of created) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  return {
    date,
    created,
    createdCount: created.length,
    activeCount: created.filter((r) => ACTIVE.includes(r.status)).length,
    cancelledCount: byStatus.cancelled ?? 0,
    byStatus,
    bookedValueMinor: created
      .filter((r) => r.status !== "cancelled" && r.status !== "expired")
      .reduce((sum, r) => sum + r.price.totalMinor, 0),
    roomsSold: created
      .filter((r) => ACTIVE.includes(r.status))
      .reduce((sum, r) => sum + r.rooms, 0),
    arrivals: reservations.filter((r) => ACTIVE.includes(r.status) && r.checkIn === date).length,
    departures: reservations.filter((r) => ACTIVE.includes(r.status) && r.checkOut === date).length,
  };
}

/** Bookings created per day for the `days` days ending on `end` (inclusive). */
export function createdPerDay(
  reservations: Reservation[],
  end: ISODate,
  days: number,
): { date: ISODate; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of reservations) {
    const key = cairoDateKey(r.createdAt);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from({ length: days }, (_, i) => {
    const date = addCalendarDays(end, i - (days - 1));
    return { date, count: counts.get(date) ?? 0 };
  });
}

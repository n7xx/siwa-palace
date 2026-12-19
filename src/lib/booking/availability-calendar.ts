import {
  BLOCKING_STATUSES,
  addCalendarDays,
  categoryAvailability,
  closureCoversRoom,
  isSellableRoom,
  rangesOverlap,
} from "./engine";
import type { BookingData, ISODate, PhysicalRoom } from "./types";

/**
 * Monthly availability for the dashboard: one truthful status per night
 * for a room type or a single room, derived from the same reservations,
 * holds and closures the booking engine sells against. Category free
 * counts come from categoryAvailability itself, so the calendar can
 * never disagree with what the website would sell that night.
 */
export type CalendarDayStatus = "available" | "partial" | "booked" | "closed" | "out_of_service";

export interface CategoryCalendarDay {
  date: ISODate;
  status: CalendarDayStatus;
  /** Sellable rooms of the type that night. */
  totalRooms: number;
  freeRooms: number;
  bookedRooms: number;
  closedRooms: number;
  outOfServiceRooms: number;
}

export interface RoomCalendarDay {
  date: ISODate;
  status: CalendarDayStatus;
}

export function monthDates(yearMonth: string): ISODate[] {
  const [year, month] = yearMonth.split("-").map(Number);
  const days = new Date(Date.UTC(year as number, month as number, 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${yearMonth}-${String(i + 1).padStart(2, "0")}`);
}

export function shiftMonth(yearMonth: string, delta: number): string {
  const [year, month] = yearMonth.split("-").map(Number);
  const value = new Date(Date.UTC(year as number, (month as number) - 1 + delta, 1));
  return value.toISOString().slice(0, 7);
}

export function categoryCalendarMonth(
  data: BookingData,
  categoryId: string,
  yearMonth: string,
  now = Date.now(),
): CategoryCalendarDay[] {
  const rooms = data.rooms.filter((room) => room.categoryId === categoryId);
  const sellable = rooms.filter(isSellableRoom);
  const outOfServiceRooms = rooms.length - sellable.length;
  return monthDates(yearMonth).map((date) => {
    const next = addCalendarDays(date, 1);
    const bookedRooms =
      data.reservations
        .filter(
          (res) =>
            res.categoryId === categoryId &&
            BLOCKING_STATUSES.includes(res.status) &&
            rangesOverlap(res.checkIn, res.checkOut, date, next),
        )
        .reduce((sum, res) => sum + res.rooms, 0) +
      data.holds
        .filter(
          (hold) =>
            !hold.reservationId &&
            hold.categoryId === categoryId &&
            hold.expiresAt > now &&
            rangesOverlap(hold.checkIn, hold.checkOut, date, next),
        )
        .reduce((sum, hold) => sum + hold.rooms, 0);
    const closedRooms = sellable.filter((room) =>
      data.blocks.some(
        (block) =>
          closureCoversRoom(block, room) && rangesOverlap(block.start, block.end, date, next),
      ),
    ).length;
    const freeRooms = categoryAvailability(data, categoryId, date, next, now);
    const status: CalendarDayStatus =
      sellable.length === 0
        ? "out_of_service"
        : freeRooms === sellable.length && bookedRooms === 0 && closedRooms === 0
          ? "available"
          : freeRooms > 0
            ? "partial"
            : closedRooms >= sellable.length
              ? "closed"
              : "booked";
    return {
      date,
      status,
      totalRooms: sellable.length,
      freeRooms,
      bookedRooms,
      closedRooms,
      outOfServiceRooms,
    };
  });
}

export function roomCalendarMonth(
  data: BookingData,
  room: PhysicalRoom,
  yearMonth: string,
  now = Date.now(),
): RoomCalendarDay[] {
  return monthDates(yearMonth).map((date) => {
    const next = addCalendarDays(date, 1);
    if (!isSellableRoom(room)) return { date, status: "out_of_service" as const };
    const closed = data.blocks.some(
      (block) =>
        closureCoversRoom(block, room) && rangesOverlap(block.start, block.end, date, next),
    );
    if (closed) return { date, status: "closed" as const };
    const booked = data.reservations.some(
      (res) =>
        BLOCKING_STATUSES.includes(res.status) &&
        rangesOverlap(res.checkIn, res.checkOut, date, next) &&
        (res.roomId === room.id || (res.roomIds ?? []).includes(room.id)),
    );
    // An unassigned booking can still sell out the whole type that
    // night; the day is then not sellable even though this exact room
    // carries no assignment.
    const typeSoldOut = categoryAvailability(data, room.categoryId, date, next, now) === 0;
    return { date, status: booked || typeSoldOut ? ("booked" as const) : ("available" as const) };
  });
}

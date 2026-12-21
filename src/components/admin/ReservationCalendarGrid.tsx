import { Fragment, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { BookingData } from "@/lib/booking/types";
import { DEFAULT_CALENDAR_COLOR } from "@/lib/calendar-colors";
import { canonicalRoomCategories } from "@/lib/room-categories";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const addDays = (date: string, n: number) =>
  validDate(date) ? iso(new Date(Date.parse(date) + n * DAY)) : date;
const ACTIVE = new Set(["pending", "awaiting_payment", "confirmed", "checked_in"]);

export interface CalendarBookingPick {
  checkIn: string;
  checkOut: string;
  roomId: string;
  categoryId: string;
}

/**
 * Excel-like reservation calendar: dates across, every physical room a row.
 * Search a period to see free rooms, click free days in one room, then book.
 */
export function ReservationCalendarGrid({
  data,
  lang,
  canWrite,
  onBook,
  onOpenReservation,
  onPickChange,
}: {
  data: BookingData;
  lang: string;
  canWrite: boolean;
  onBook: (pick: CalendarBookingPick) => void;
  onOpenReservation: (id: string) => void;
  onPickChange?: (pick: CalendarBookingPick | null) => void;
}) {
  const ar = lang === "ar";
  const today = iso(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 2));
  const [windowStart, setWindowStart] = useState(today);
  const [pick, setPick] = useState<{ roomId: string; start: string; end: string } | null>(null);

  const categories = canonicalRoomCategories(data.categories).filter((c) => c.active);
  const days = useMemo(
    () => Array.from({ length: 14 }, (_, i) => addDays(windowStart, i)),
    [windowStart],
  );
  const active = data.reservations.filter((r) => ACTIVE.has(r.status) && !r.archivedAt);

  const reservationOn = (roomId: string, date: string) =>
    active.find(
      (r) =>
        (r.roomIds?.includes(roomId) || r.roomId === roomId) &&
        r.checkIn <= date &&
        date < r.checkOut,
    );
  const blockedOn = (roomId: string, categoryId: string, date: string) =>
    data.blocks.some(
      (b) =>
        b.start <= date &&
        date < b.end &&
        (b.scope === "all" ||
          (b.scope === "category" ? b.categoryId === categoryId : b.roomId === roomId)),
    );

  const freeInPeriod = (categoryId?: string) =>
    data.rooms.filter(
      (room) =>
        room.active &&
        (!categoryId || room.categoryId === categoryId) &&
        to > from &&
        !active.some(
          (r) =>
            (r.roomIds?.includes(room.id) || r.roomId === room.id) &&
            r.checkIn < to &&
            from < r.checkOut,
        ) &&
        !data.blocks.some(
          (b) =>
            b.start < to &&
            from < b.end &&
            (b.scope === "all" ||
              (b.scope === "category" ? b.categoryId === room.categoryId : b.roomId === room.id)),
        ),
    ).length;

  const freeOn = (date: string, categoryId?: string) =>
    data.rooms.filter(
      (room) =>
        room.active &&
        (!categoryId || room.categoryId === categoryId) &&
        !reservationOn(room.id, date) &&
        !blockedOn(room.id, room.categoryId, date),
    ).length;
  const totalOn = (categoryId?: string) =>
    data.rooms.filter((r) => r.active && (!categoryId || r.categoryId === categoryId)).length;

  const clickCell = (roomId: string, date: string) => {
    if (!canWrite) return;
    const next =
      !pick || pick.roomId !== roomId || date < pick.start
        ? { roomId, start: date, end: date }
        : { roomId, start: pick.start, end: date };
    setPick(next);
    const room = data.rooms.find((r) => r.id === roomId);
    if (room)
      onPickChange?.({
        checkIn: next.start,
        checkOut: addDays(next.end, 1),
        roomId: room.id,
        categoryId: room.categoryId,
      });
  };

  const pickedRoom = pick ? data.rooms.find((r) => r.id === pick.roomId) : undefined;
  const dateInput =
    "min-h-11 rounded-xl border border-copper/40 bg-gradient-to-b from-amber-50 to-card px-3 font-bold shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper dark:from-card";

  return (
    <section className="reservation-calendar overflow-hidden rounded-3xl border border-copper/30 bg-card shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-secondary/40 p-4">
        <h2 className="flex items-center gap-2 text-lg font-extrabold">
          <CalendarDays className="text-copper" aria-hidden />
          {ar ? "تقويم الحجوزات" : "Reservation calendar"}
        </h2>
        <div className="ms-auto flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold text-muted-foreground">
            {ar ? "من يوم" : "From"}
            <input
              type="date"
              lang="ar-EG"
              value={from}
              onChange={(e) => {
                if (!validDate(e.target.value)) return;
                setFrom(e.target.value);
                setWindowStart(e.target.value);
              }}
              className={dateInput + " mt-1 block"}
            />
          </label>
          <label className="text-xs font-bold text-muted-foreground">
            {ar ? "ليوم" : "To"}
            <input
              type="date"
              lang="ar-EG"
              value={to}
              min={addDays(from, 1)}
              onChange={(e) => validDate(e.target.value) && setTo(e.target.value)}
              className={dateInput + " mt-1 block"}
            />
          </label>
          <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-emerald-600/40 bg-emerald-500/10 px-4 font-extrabold text-emerald-800 dark:text-emerald-200">
            <Search size={16} aria-hidden />
            {ar
              ? `${freeInPeriod()} أوضة فاضية في الفترة دي`
              : `${freeInPeriod()} free rooms in this period`}
          </span>
        </div>
        <div className="flex w-full flex-wrap gap-2 text-xs font-bold">
          {categories.map((c) => (
            <span key={c.id} className="rounded-full border border-border bg-card px-3 py-1.5">
              {c.name.en ?? c.id}: {freeInPeriod(c.id)} {ar ? "فاضية" : "free"}
            </span>
          ))}
          <span className="ms-auto flex items-center gap-2">
            <span className="inline-block size-3 rounded bg-emerald-200 ring-1 ring-emerald-600" />
            {ar ? "متاحة" : "Available"}
            <span
              className="inline-block size-3 rounded ring-1 ring-black/20"
              style={{ backgroundColor: DEFAULT_CALENDAR_COLOR }}
            />
            {ar ? "محجوزة" : "Booked"}
            <span className="inline-block size-3 rounded bg-zinc-400 ring-1 ring-zinc-600" />
            {ar ? "مقفولة" : "Closed"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <button
          type="button"
          onClick={() => setWindowStart(addDays(windowStart, -7))}
          className="inline-flex min-h-10 items-center gap-1 rounded-full border border-border px-3 font-bold hover:bg-secondary"
        >
          <ChevronRight size={16} aria-hidden /> {ar ? "أسبوع قبل" : "Previous week"}
        </button>
        <button
          type="button"
          onClick={() => setWindowStart(today)}
          className="min-h-10 rounded-full border border-copper/40 px-4 font-extrabold text-copper hover:bg-copper/10"
        >
          {ar ? "النهارده" : "Today"}
        </button>
        <button
          type="button"
          onClick={() => setWindowStart(addDays(windowStart, 7))}
          className="inline-flex min-h-10 items-center gap-1 rounded-full border border-border px-3 font-bold hover:bg-secondary"
        >
          {ar ? "أسبوع بعد" : "Next week"} <ChevronLeft size={16} aria-hidden />
        </button>
      </div>

      <div className="overflow-x-auto p-4" dir="ltr">
        <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-center text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-36 bg-card p-2 text-start font-extrabold">
                {ar ? "الأوضة" : "Room"}
              </th>
              {days.map((d) => (
                <th
                  key={d}
                  className={
                    "min-w-20 border-b border-border p-1.5 font-bold " +
                    (d === today ? "text-copper" : "text-muted-foreground")
                  }
                >
                  {new Date(d + "T12:00:00").toLocaleDateString(ar ? "ar-EG" : "en-GB", {
                    weekday: "short",
                  })}
                  <span className="block text-sm font-extrabold text-foreground">
                    {d.slice(8)}/{d.slice(5, 7)}
                  </span>
                  <span
                    className="mt-0.5 block whitespace-nowrap rounded-full bg-emerald-500/15 px-1 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-200"
                    dir="ltr"
                  >
                    {freeOn(d)}/{totalOn()} {ar ? "فاضية" : "free"}
                  </span>
                  <span
                    className="mt-0.5 block whitespace-nowrap text-[10px] font-bold text-muted-foreground"
                    dir="ltr"
                  >
                    {categories
                      .map(
                        (c) =>
                          `${(c.name.en ?? c.id).slice(0, 1)} ${freeOn(d, c.id)}/${totalOn(c.id)}`,
                      )
                      .join(" · ")}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {categories.map((cat) => (
              <Fragment key={cat.id}>
                <tr key={cat.id + "-head"}>
                  <td
                    colSpan={15}
                    className="bg-secondary/60 px-2 py-1.5 text-start font-extrabold text-copper"
                  >
                    {cat.name.en ?? cat.id}
                  </td>
                </tr>
                {data.rooms
                  .filter((r) => r.categoryId === cat.id && r.active)
                  .map((room) => (
                    <tr key={room.id}>
                      <th className="sticky left-0 z-10 bg-card p-2 text-start font-bold">
                        {room.label}
                        {pick?.roomId === room.id && (
                          <button
                            type="button"
                            onClick={() =>
                              onBook({
                                checkIn: pick.start,
                                checkOut: addDays(pick.end, 1),
                                roomId: room.id,
                                categoryId: room.categoryId,
                              })
                            }
                            className="mt-1.5 block min-h-10 w-full rounded-full bg-primary px-3 text-xs font-extrabold text-primary-foreground ring-2 ring-copper/50 transition hover:brightness-110"
                          >
                            {ar ? "احجز دلوقتي" : "Book now"}
                          </button>
                        )}
                      </th>
                      {days.map((d) => {
                        const res = reservationOn(room.id, d);
                        const blocked = !res && blockedOn(room.id, cat.id, d);
                        const selected =
                          pick?.roomId === room.id && pick.start <= d && d <= pick.end;
                        return (
                          <td key={d} className="p-0.5">
                            <button
                              type="button"
                              disabled={!res && (blocked || !canWrite)}
                              title={
                                res
                                  ? `${res.guest.name} · ${res.reference}`
                                  : blocked
                                    ? ar
                                      ? "مقفولة"
                                      : "Closed"
                                    : ar
                                      ? "متاحة، دوس للاختيار"
                                      : "Available, click to select"
                              }
                              onClick={() =>
                                res ? onOpenReservation(res.id) : clickCell(room.id, d)
                              }
                              className={
                                "flex h-11 w-full min-w-11 items-center justify-center rounded-lg text-sm font-extrabold tabular-nums transition sm:h-10 " +
                                (res
                                  ? "text-white shadow-sm hover:brightness-110"
                                  : blocked
                                    ? "cursor-not-allowed bg-zinc-300 text-zinc-600 dark:bg-zinc-700"
                                    : selected
                                      ? "bg-copper text-white ring-2 ring-copper ring-offset-1"
                                      : "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-200")
                              }
                              style={
                                res
                                  ? { backgroundColor: res.calendarColor || DEFAULT_CALENDAR_COLOR }
                                  : undefined
                              }
                            >
                              {res
                                ? res.guest.name.split(" ")[0]
                                : blocked
                                  ? "✕"
                                  : Number(d.slice(8))}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {pick && pickedRoom && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border bg-copper/10 p-4">
          <p className="font-extrabold">
            {pickedRoom.label}: {pick.start} ← {addDays(pick.end, 1)}
          </p>
          <button
            type="button"
            className="ms-auto min-h-11 rounded-full bg-primary px-6 font-extrabold text-primary-foreground hover:brightness-110"
            onClick={() =>
              onBook({
                checkIn: pick.start,
                checkOut: addDays(pick.end, 1),
                roomId: pickedRoom.id,
                categoryId: pickedRoom.categoryId,
              })
            }
          >
            {ar ? "احجز الأوضة دي" : "Book this room"}
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-border bg-card px-4 font-bold"
            onClick={() => {
              setPick(null);
              onPickChange?.(null);
            }}
          >
            {ar ? "إلغاء الاختيار" : "Clear"}
          </button>
        </div>
      )}
      <p className="px-4 pb-4 text-xs text-muted-foreground">
        {ar
          ? "دوس على أول يوم فاضي وبعدين آخر يوم في نفس الأوضة، وبعدين احجز. دوس على حجز موجود عشان تفتح تفاصيله."
          : "Click the first free day then the last day in the same room, then book. Click an existing booking to open it."}
      </p>
    </section>
  );
}

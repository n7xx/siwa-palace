import { useMemo, useState } from "react";
import { CalendarDays, CalendarOff, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/admin/DashboardUI";
import { useBooking } from "@/lib/booking/db";
import { todayISO } from "@/lib/booking/engine";
import {
  categoryCalendarMonth,
  roomCalendarMonth,
  shiftMonth,
  type CalendarDayStatus,
} from "@/lib/booking/availability-calendar";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { importedText } from "@/lib/booking-listing-copy";
import { formatDate } from "@/lib/currency";
import { localeFor } from "@/lib/currency";

const STATUS_CLASS: Record<CalendarDayStatus, string> = {
  available: "border-primary/40 bg-primary/10 text-foreground",
  partial: "border-copper/50 bg-copper/15 text-foreground",
  booked: "border-destructive/40 bg-destructive/10 text-foreground",
  closed: "border-border bg-muted text-muted-foreground",
  out_of_service: "border-border bg-background text-muted-foreground line-through",
};

/**
 * Monthly availability calendar for Rooms & inventory: pick a room type
 * or one room and see free, partly available, booked, closed and
 * out-of-service nights, with a free-day count and a shortcut into the
 * existing close-rooms flow for the selected type or room.
 */
export function AvailabilityCalendar({
  canWrite,
  onCloseRooms,
}: {
  canWrite: boolean;
  onCloseRooms: (target: { scope: "room" | "category"; id: string }) => void;
}) {
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const { data } = useBooking();
  const [mode, setMode] = useState<"category" | "room">("category");
  const [categoryId, setCategoryId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));

  const selectedCategory =
    data.categories.find((c) => c.id === categoryId) ?? data.categories[0] ?? null;
  const selectedRoom = data.rooms.find((r) => r.id === roomId) ?? data.rooms[0] ?? null;

  const categoryDays = useMemo(
    () => (selectedCategory ? categoryCalendarMonth(data, selectedCategory.id, month) : []),
    [data, selectedCategory, month],
  );
  const roomDays = useMemo(
    () => (selectedRoom ? roomCalendarMonth(data, selectedRoom, month) : []),
    [data, selectedRoom, month],
  );
  const days = mode === "category" ? categoryDays : roomDays;
  const freeDays = days.filter(
    (day) => day.status === "available" || day.status === "partial",
  ).length;

  const monthLabel = new Intl.DateTimeFormat(localeFor(lang), {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
  const weekdayLabels = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(localeFor(lang), { weekday: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2024, 0, 1 + i)),
    ),
  );
  const firstWeekday = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const statusLabel = (status: CalendarDayStatus) =>
    status === "available"
      ? dc("calAvailable")
      : status === "partial"
        ? dc("calPartial")
        : status === "booked"
          ? dc("calBooked")
          : status === "closed"
            ? dc("calClosed")
            : dc("outOfService");

  if (data.categories.length === 0 && data.rooms.length === 0) return null;

  return (
    <Panel title={dc("availabilityCalendar")} icon={CalendarDays}>
      <p className="text-sm text-muted-foreground">{dc("availabilityCalendarHint")}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/50 p-1" role="group">
          {(
            [
              ["category", dc("roomTypes")],
              ["room", dc("calendarRoom")],
            ] as const
          ).map(([value, text]) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={mode === value}
              disabled={value === "room" && data.rooms.length === 0}
              onClick={() => setMode(value)}
              className={
                mode === value
                  ? "border border-border bg-card text-copper shadow-sm"
                  : "border border-transparent text-muted-foreground"
              }
            >
              {text}
            </Button>
          ))}
        </div>
        {mode === "category" ? (
          <select
            aria-label={dc("roomTypes")}
            value={selectedCategory?.id ?? ""}
            onChange={(e) => setCategoryId(e.target.value)}
            className="min-h-10 rounded-md border border-border bg-card px-3 py-2 text-sm"
          >
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {importedText(c.name, lang) || dc("unnamedRoom")}
              </option>
            ))}
          </select>
        ) : (
          <select
            aria-label={dc("calendarRoom")}
            value={selectedRoom?.id ?? ""}
            onChange={(e) => setRoomId(e.target.value)}
            className="min-h-10 rounded-md border border-border bg-card px-3 py-2 text-sm"
          >
            {data.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label || dc("unnamedRoom")}
              </option>
            ))}
          </select>
        )}
        <div className="ms-auto flex items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={dc("previousMonth")}
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
          >
            <ChevronLeft className="rtl:rotate-180" aria-hidden />
          </Button>
          <span className="min-w-36 text-center font-medium">{monthLabel}</span>
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={dc("nextMonth")}
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
          >
            <ChevronRight className="rtl:rotate-180" aria-hidden />
          </Button>
        </div>
      </div>

      <p role="status" className="mt-3 text-sm font-medium">
        {freeDays} {dc("calendarFreeDays")}
      </p>

      <div className="mt-3 grid grid-cols-7 gap-1.5" role="grid" aria-label={monthLabel}>
        {weekdayLabels.map((label) => (
          <div key={label} className="pb-1 text-center text-[11px] text-muted-foreground">
            {label}
          </div>
        ))}
        {Array.from({ length: firstWeekday }, (_, i) => (
          <div key={`blank-${i}`} aria-hidden />
        ))}
        {days.map((day) => {
          const categoryDay =
            mode === "category" ? categoryDays.find((d) => d.date === day.date) : null;
          const detail = categoryDay
            ? `${statusLabel(day.status)} · ${categoryDay.freeRooms}/${categoryDay.totalRooms}`
            : statusLabel(day.status);
          return (
            <div
              key={day.date}
              role="gridcell"
              title={`${formatDate(day.date, lang)} · ${detail}`}
              aria-label={`${formatDate(day.date, lang)} · ${detail}`}
              data-status={day.status}
              className={`min-h-14 rounded-md border p-1.5 text-sm ${STATUS_CLASS[day.status]} ${
                day.date === todayISO() ? "ring-2 ring-copper" : ""
              }`}
            >
              <span className="font-semibold">{Number(day.date.slice(8))}</span>
              {categoryDay && (
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  {categoryDay.freeRooms}/{categoryDay.totalRooms}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {(["available", "partial", "booked", "closed", "out_of_service"] as const).map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-3 rounded border ${STATUS_CLASS[status]}`} />
            {statusLabel(status)}
          </span>
        ))}
        {canWrite && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ms-auto"
            onClick={() =>
              mode === "category" && selectedCategory
                ? onCloseRooms({ scope: "category", id: selectedCategory.id })
                : selectedRoom
                  ? onCloseRooms({ scope: "room", id: selectedRoom.id })
                  : undefined
            }
          >
            <CalendarOff aria-hidden />
            {dc("closeRooms")}
          </Button>
        )}
      </div>
    </Panel>
  );
}

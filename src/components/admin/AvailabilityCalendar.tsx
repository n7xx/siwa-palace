import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { CalendarDays, CalendarOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Panel } from "@/components/admin/DashboardUI";
import { useBooking } from "@/lib/booking/db";
import { todayISO } from "@/lib/booking/engine";
import {
  categoryCalendarMonth,
  roomCalendarMonth,
  type CalendarDayStatus,
  type CategoryCalendarDay,
  type RoomCalendarDay,
} from "@/lib/booking/availability-calendar";
import { useCalendarLocale } from "@/lib/booking/calendar-copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { importedText } from "@/lib/booking-listing-copy";
import { formatDate } from "@/lib/currency";

const STATUS_DOT: Record<CalendarDayStatus, string> = {
  available: "bg-primary",
  partial: "bg-copper",
  booked: "bg-destructive",
  closed: "bg-muted-foreground",
  out_of_service: "bg-border",
};

/**
 * Monthly availability calendar for Rooms & inventory. It deliberately
 * uses the same single-month DayPicker calendar, cell size, caption and
 * weekday row as the public website /book date picker, while keeping
 * the dashboard room type / room selector and availability counts.
 * A two-month grid overlapped inside the dashboard panel, so this stays
 * one compact month at every viewport width.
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
  const locale = useCalendarLocale();
  const { data } = useBooking();
  const [mode, setMode] = useState<"category" | "room">("category");
  const [categoryId, setCategoryId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [month, setMonth] = useState<Date>(() => parseISO(`${todayISO().slice(0, 7)}-01`));

  const selectedCategory =
    data.categories.find((c) => c.id === categoryId) ?? data.categories[0] ?? null;
  const selectedRoom = data.rooms.find((r) => r.id === roomId) ?? data.rooms[0] ?? null;
  const monthKey = format(month, "yyyy-MM");

  const categoryDays = useMemo<CategoryCalendarDay[]>(
    () => (selectedCategory ? categoryCalendarMonth(data, selectedCategory.id, monthKey) : []),
    [data, selectedCategory, monthKey],
  );
  const roomDays = useMemo<RoomCalendarDay[]>(
    () => (selectedRoom ? roomCalendarMonth(data, selectedRoom, monthKey) : []),
    [data, selectedRoom, monthKey],
  );
  const days = mode === "category" ? categoryDays : roomDays;
  const dayByDate = useMemo(() => new Map(days.map((day) => [day.date, day])), [days]);
  const categoryDayByDate = useMemo(
    () => new Map(categoryDays.map((day) => [day.date, day])),
    [categoryDays],
  );
  const currentMonthDays = days.filter((day) => day.date.startsWith(monthKey));
  const freeDays = currentMonthDays.filter(
    (day) => day.status === "available" || day.status === "partial",
  ).length;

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
  const hasStatus = (status: CalendarDayStatus) => (date: Date) =>
    dayByDate.get(format(date, "yyyy-MM-dd"))?.status === status;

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
        <p role="status" className="ms-auto text-sm font-medium">
          {freeDays} {dc("calendarFreeDays")}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs">
        {(["available", "partial", "booked", "closed", "out_of_service"] as const).map((status) => (
          <span key={status} className="flex items-center gap-1.5">
            <span aria-hidden className={`size-2 rounded-full ${STATUS_DOT[status]}`} />
            {statusLabel(status)}
          </span>
        ))}
      </div>

      <div className="availability-calendar mt-5 flex justify-center border-y border-border bg-background/50 py-4">
        <Calendar
          mode="single"
          numberOfMonths={1}
          month={month}
          onMonthChange={setMonth}
          locale={locale}
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="mx-auto w-fit max-w-full bg-card p-4 [--cell-size:2.25rem] min-[380px]:[--cell-size:2.5rem]"
          classNames={{
            caption_label: "text-base font-medium",
            today: "rounded-md bg-secondary text-copper ring-1 ring-inset ring-copper/40",
            outside: "text-muted-foreground opacity-50",
          }}
          modifiers={{
            available: hasStatus("available"),
            partial: hasStatus("partial"),
            booked: hasStatus("booked"),
            closed: hasStatus("closed"),
            outOfService: hasStatus("out_of_service"),
          }}
          modifiersClassNames={{
            available: "[&_button]:text-primary [&_button]:bg-primary/5",
            partial: "[&_button]:text-copper [&_button]:bg-copper/15",
            booked:
              "[&_button]:!text-destructive [&_button]:!bg-destructive/15 [&_button]:disabled:opacity-100",
            closed: "[&_button]:text-muted-foreground [&_button]:bg-muted",
            outOfService:
              "[&_button]:text-muted-foreground [&_button]:line-through [&_button]:opacity-60",
          }}
          components={{
            DayButton: (props) => {
              const date = format(props.day.date, "yyyy-MM-dd");
              const day = dayByDate.get(date);
              const categoryDay = mode === "category" ? categoryDayByDate.get(date) : undefined;
              const detail = day
                ? categoryDay
                  ? `${statusLabel(day.status)} · ${categoryDay.freeRooms}/${categoryDay.totalRooms}`
                  : statusLabel(day.status)
                : "";
              const label = `${formatDate(date, lang)}${detail ? ` · ${detail}` : ""}`;
              return (
                <CalendarDayButton
                  {...props}
                  aria-label={label}
                  title={label}
                  data-status={day?.status}
                  data-date={date}
                >
                  <span className="leading-none">{props.day.date.getDate()}</span>
                  {categoryDay && (
                    <span className="text-[9px] leading-none text-muted-foreground">
                      {categoryDay.freeRooms}/{categoryDay.totalRooms}
                    </span>
                  )}
                </CalendarDayButton>
              );
            },
          }}
        />
      </div>

      {canWrite && (
        <div className="mt-4 flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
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
        </div>
      )}
    </Panel>
  );
}

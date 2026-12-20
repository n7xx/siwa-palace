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
import { formatNumber } from "@/lib/locales";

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
  const [selectedDate, setSelectedDate] = useState<string>(() => todayISO());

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
  const selectedDay = dayByDate.get(selectedDate);
  const selectedCategoryDay = mode === "category" ? categoryDayByDate.get(selectedDate) : undefined;
  const freeOfTotal = (day: CategoryCalendarDay) =>
    dc("calendarFreeOfTotal")
      .replace("{free}", formatNumber(lang, day.freeRooms))
      .replace("{total}", formatNumber(lang, day.totalRooms));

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

      {mode === "category" && (
        <p className="mt-4 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-sm leading-6">
          <bdi
            dir="ltr"
            className="me-2 inline-flex rounded-md bg-primary/15 px-2 py-0.5 font-bold tabular-nums text-primary"
          >
            5/5
          </bdi>
          {dc("calendarCountHint")}
        </p>
      )}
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
          selected={parseISO(selectedDate)}
          onSelect={(date) => date && setSelectedDate(format(date, "yyyy-MM-dd"))}
          onMonthChange={(nextMonth) => {
            setMonth(nextMonth);
            const nextKey = format(nextMonth, "yyyy-MM");
            if (!selectedDate.startsWith(nextKey)) setSelectedDate(`${nextKey}-01`);
          }}
          locale={locale}
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="mx-auto w-fit max-w-full rounded-2xl border border-border bg-card p-3 shadow-sm [--cell-size:2.65rem] min-[420px]:[--cell-size:3.1rem] sm:p-5 sm:[--cell-size:3.35rem]"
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
            available:
              "[&_button]:border [&_button]:border-primary/30 [&_button]:text-primary [&_button]:bg-primary/10",
            partial:
              "[&_button]:border [&_button]:border-copper/40 [&_button]:text-copper [&_button]:bg-copper/15",
            booked:
              "[&_button]:border [&_button]:border-destructive/35 [&_button]:!text-destructive [&_button]:!bg-destructive/15 [&_button]:disabled:opacity-100",
            closed:
              "[&_button]:border [&_button]:border-border [&_button]:text-muted-foreground [&_button]:bg-muted",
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
                  ? `${statusLabel(day.status)} · ${freeOfTotal(categoryDay)}`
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
                  <span className="text-sm font-bold leading-none tabular-nums">
                    {props.day.date.getDate()}
                  </span>
                  {categoryDay && (
                    <span
                      dir="ltr"
                      className="rounded-full bg-background/80 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums shadow-sm"
                    >
                      {formatNumber(lang, categoryDay.freeRooms)}/
                      {formatNumber(lang, categoryDay.totalRooms)}
                    </span>
                  )}
                </CalendarDayButton>
              );
            },
          }}
        />
      </div>

      {selectedDay && (
        <section
          aria-label={dc("calendarSelectedDay")}
          className="mx-auto mt-4 grid max-w-2xl gap-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-sm sm:grid-cols-[1fr_auto] sm:items-center"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {dc("calendarSelectedDay")}
            </p>
            <p className="mt-1 text-base font-bold">
              <bdi>{formatDate(selectedDate, lang)}</bdi>
              <span className="ms-2 font-semibold text-muted-foreground">
                {statusLabel(selectedDay.status)}
              </span>
            </p>
            {selectedCategoryDay && (
              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                <span>
                  {dc("calendarBookedRooms").replace(
                    "{count}",
                    formatNumber(lang, selectedCategoryDay.bookedRooms),
                  )}
                </span>
                <span>
                  {dc("calendarClosedRooms").replace(
                    "{count}",
                    formatNumber(lang, selectedCategoryDay.closedRooms),
                  )}
                </span>
                {selectedCategoryDay.outOfServiceRooms > 0 && (
                  <span>
                    {dc("calendarOutOfServiceRooms").replace(
                      "{count}",
                      formatNumber(lang, selectedCategoryDay.outOfServiceRooms),
                    )}
                  </span>
                )}
              </p>
            )}
          </div>
          {selectedCategoryDay && (
            <p className="rounded-xl bg-primary/10 px-4 py-3 text-center font-bold text-primary">
              <bdi dir="ltr" className="block text-xl tabular-nums">
                {formatNumber(lang, selectedCategoryDay.freeRooms)}/
                {formatNumber(lang, selectedCategoryDay.totalRooms)}
              </bdi>
              <span className="mt-1 block text-xs">{freeOfTotal(selectedCategoryDay)}</span>
            </p>
          )}
        </section>
      )}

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

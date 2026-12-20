import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { CalendarDays, CalendarOff, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Panel } from "@/components/admin/DashboardUI";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
import { useBc } from "@/lib/booking/copy";
import { FieldError, inputCls } from "@/components/admin/AdminUI";
import { clientSaveError, type SaveResult } from "@/lib/save-errors";

import { formatDate } from "@/lib/currency";
import { formatNumber } from "@/lib/locales";
import { canonicalRoomCategories } from "@/lib/room-categories";

export type CalendarClosureTarget = {
  scope: "all" | "category" | "room";
  id: string;
};

export function SelectAllToggle({
  checked,
  indeterminate,
  selectLabel,
  clearLabel,
  onToggle,
}: {
  checked: boolean;
  indeterminate: boolean;
  selectLabel: string;
  clearLabel: string;
  onToggle: () => void;
}) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm font-medium hover:bg-secondary/60">
      <input
        type="checkbox"
        className="size-4 shrink-0 accent-current"
        checked={checked}
        aria-checked={indeterminate ? "mixed" : checked}
        ref={(el) => {
          if (el) el.indeterminate = indeterminate;
        }}
        onChange={onToggle}
      />
      <span>{checked ? clearLabel : selectLabel}</span>
    </label>
  );
}

// Legend dots and day cells share one explicit status palette so what the
// legend promises is exactly what appears on the calendar, in both themes:
// available green, partial orange, booked red, closed gray, out of service dark.
const STATUS_DOT: Record<CalendarDayStatus, string> = {
  available: "bg-emerald-500 ring-emerald-700/50 dark:bg-emerald-400 dark:ring-emerald-200/60",
  partial: "bg-orange-500 ring-orange-700/50 dark:bg-orange-400 dark:ring-orange-200/60",
  booked: "bg-red-500 ring-red-700/50 dark:bg-red-400 dark:ring-red-200/60",
  closed: "bg-zinc-500 ring-zinc-700/50 dark:bg-zinc-400 dark:ring-zinc-200/60",
  out_of_service: "bg-zinc-900 ring-zinc-500 dark:bg-zinc-950 dark:ring-zinc-300",
};

const STATUS_CELL: Record<CalendarDayStatus, string> = {
  available:
    "[&_button]:rounded-lg [&_button]:border [&_button]:border-emerald-600/60 [&_button]:bg-emerald-500/20 [&_button]:text-emerald-950 [&_button]:hover:bg-emerald-500/35 dark:[&_button]:border-emerald-400/70 dark:[&_button]:bg-emerald-400/25 dark:[&_button]:text-emerald-50 dark:[&_button]:hover:bg-emerald-400/40",
  partial:
    "[&_button]:rounded-lg [&_button]:border [&_button]:border-orange-600/70 [&_button]:bg-orange-500/25 [&_button]:text-orange-950 [&_button]:hover:bg-orange-500/40 dark:[&_button]:border-orange-400/80 dark:[&_button]:bg-orange-400/30 dark:[&_button]:text-orange-50 dark:[&_button]:hover:bg-orange-400/45",
  booked:
    "[&_button]:rounded-lg [&_button]:border [&_button]:border-red-600/60 [&_button]:bg-red-500/20 [&_button]:text-red-950 [&_button]:hover:bg-red-500/35 [&_button]:disabled:opacity-100 dark:[&_button]:border-red-400/70 dark:[&_button]:bg-red-400/25 dark:[&_button]:text-red-50 dark:[&_button]:hover:bg-red-400/40",
  closed:
    "[&_button]:rounded-lg [&_button]:border [&_button]:border-zinc-500/70 [&_button]:bg-zinc-500/25 [&_button]:text-zinc-900 [&_button]:hover:bg-zinc-500/40 dark:[&_button]:border-zinc-400/80 dark:[&_button]:bg-zinc-400/30 dark:[&_button]:text-zinc-50 dark:[&_button]:hover:bg-zinc-400/45",
  out_of_service:
    "[&_button]:rounded-lg [&_button]:border [&_button]:border-zinc-700 [&_button]:bg-zinc-800 [&_button]:text-zinc-50 [&_button]:line-through [&_button]:opacity-90 [&_button]:hover:bg-zinc-700 dark:[&_button]:border-zinc-300/70 dark:[&_button]:bg-zinc-950 dark:[&_button]:text-zinc-100 dark:[&_button]:hover:bg-zinc-900",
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
  onCloseRooms: (
    targets: CalendarClosureTarget[],
    input: { start: string; end: string; reason: string },
  ) => Promise<SaveResult | null>;
}) {
  const dc = useDashboardCopy();
  const bc = useBc();
  const { lang } = useI18n();
  const locale = useCalendarLocale();
  const { data } = useBooking();
  const categories = canonicalRoomCategories(data.categories);
  const rooms = data.rooms.filter((room) => categories.some((c) => c.id === room.categoryId));
  const [mode, setMode] = useState<"category" | "room">("category");
  const [categoryId, setCategoryId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [checkedCategoryIds, setCheckedCategoryIds] = useState<Set<string>>(new Set());
  const [checkedRoomIds, setCheckedRoomIds] = useState<Set<string>>(new Set());
  const [allRooms, setAllRooms] = useState(false);
  const [closureStart, setClosureStart] = useState("");
  const [closureEnd, setClosureEnd] = useState("");
  const [closureReason, setClosureReason] = useState("");
  const [closureErrors, setClosureErrors] = useState<Record<string, string>>({});
  const [closing, setClosing] = useState(false);
  const [month, setMonth] = useState<Date>(() => parseISO(`${todayISO().slice(0, 7)}-01`));
  const [selectedDate, setSelectedDate] = useState<string>(() => todayISO());

  const selectedCategory = categories.find((c) => c.id === categoryId) ?? categories[0] ?? null;
  const selectedRoom = rooms.find((r) => r.id === roomId) ?? rooms[0] ?? null;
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

  const toggleChecked = (set: Set<string>, id: string, checked: boolean) => {
    const next = new Set(set);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  };
  const closureTargets = [
    ...(allRooms ? [{ scope: "all" as const, id: "all", label: dc("closureAll") }] : []),
    ...[...checkedCategoryIds].map((id) => ({
      scope: "category" as const,
      id,
      label: `${dc("closureCategory")}: ${importedText(data.categories.find((c) => c.id === id)?.name ?? { en: "" }, lang) || id}`,
    })),
    ...[...checkedRoomIds]
      .filter(
        (id) =>
          !allRooms &&
          !checkedCategoryIds.has(data.rooms.find((r) => r.id === id)?.categoryId ?? ""),
      )
      .map((id) => ({
        scope: "room" as const,
        id,
        label: `${dc("closureRoom")}: ${data.rooms.find((r) => r.id === id)?.label ?? id}`,
      })),
  ];
  const affectedRoomIds = new Set(
    data.rooms
      .filter((r) => allRooms || checkedCategoryIds.has(r.categoryId) || checkedRoomIds.has(r.id))
      .map((r) => r.id),
  );
  const conflictsFor = (target: (typeof closureTargets)[number]) => {
    if (!closureStart || !closureEnd || closureEnd <= closureStart) return [];
    const covered = new Set(
      data.rooms
        .filter(
          (r) =>
            target.scope === "all" ||
            (target.scope === "category" && r.categoryId === target.id) ||
            (target.scope === "room" && r.id === target.id),
        )
        .map((r) => r.id),
    );
    return data.reservations.filter(
      (x) =>
        ["pending", "awaiting_payment", "confirmed"].includes(x.status) &&
        x.checkIn < closureEnd &&
        closureStart < x.checkOut &&
        ((x.roomIds ?? (x.roomId ? [x.roomId] : [])).some((id) => covered.has(id)) ||
          (target.scope !== "room" && (target.scope === "all" || target.id === x.categoryId))),
    );
  };
  const conflictRows = closureTargets
    .map((target) => ({ target, reservations: conflictsFor(target) }))
    .filter((row) => row.reservations.length);
  const modeItems = mode === "category" ? categories : rooms;
  const modeChecked = mode === "category" ? checkedCategoryIds : checkedRoomIds;
  const modeAllSelected = modeItems.length > 0 && modeChecked.size === modeItems.length;
  const modePartiallySelected = !modeAllSelected && modeChecked.size > 0;
  const toggleModeSelectAll = () => {
    if (mode === "category") {
      setCheckedCategoryIds(modeAllSelected ? new Set() : new Set(categories.map((c) => c.id)));
      if (!modeAllSelected && categories[0]) setCategoryId(categories[0].id);
    } else {
      setCheckedRoomIds(modeAllSelected ? new Set() : new Set(rooms.map((r) => r.id)));
      if (!modeAllSelected && rooms[0]) setRoomId(rooms[0].id);
    }
  };
  const submitClosure = async (onlyNonConflicting = false) => {
    if (closing) return;
    const local: Record<string, string> = {};
    if (!closureTargets.length) local["roomId"] = dc("closureSelectOne");
    if (!closureStart || !closureEnd || closureEnd <= closureStart)
      local["endDate"] = clientSaveError(lang, "invalid_body", "endDate").fieldErrors["endDate"]!;
    if (!closureReason.trim())
      local["reason"] = clientSaveError(lang, "invalid_body", "reason").fieldErrors["reason"]!;
    if (Object.keys(local).length) {
      setClosureErrors(local);
      return;
    }
    if (conflictRows.length && !onlyNonConflicting) {
      setClosureErrors({ startDate: dc("closureBookingConflict") });
      return;
    }
    const usable = onlyNonConflicting
      ? closureTargets.filter((t) => !conflictsFor(t).length)
      : closureTargets;
    if (!usable.length) {
      setClosureErrors({ startDate: dc("closureBookingConflict") });
      return;
    }
    setClosing(true);
    setClosureErrors({});
    try {
      const result = await onCloseRooms(
        usable.map(({ scope, id }) => ({ scope, id })),
        { start: closureStart, end: closureEnd, reason: closureReason },
      );
      if (result?.ok) {
        setCheckedCategoryIds(new Set());
        setCheckedRoomIds(new Set());
        setAllRooms(false);
        setClosureStart("");
        setClosureEnd("");
        setClosureReason("");
      } else if (result) setClosureErrors(result.error.fieldErrors);
    } finally {
      setClosing(false);
    }
  };
  const checkboxRow = (
    id: string,
    label: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
  ) => (
    <label
      key={id}
      className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-secondary/60"
    >
      <input
        type="checkbox"
        className="size-4 shrink-0 accent-current"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 flex-1 break-words">{label}</span>
    </label>
  );

  if (categories.length === 0 && rooms.length === 0) return null;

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
        <p role="status" className="ms-auto text-sm font-medium">
          {freeDays} {dc("calendarFreeDays")}
        </p>
      </div>

      <div className="mt-4">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full justify-between gap-3 sm:w-80"
              aria-label={mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
            >
              <span className="min-w-0 truncate text-start">
                {mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold tabular-nums">
                  {formatNumber(lang, modeChecked.size)} {dc("closureSelectedCount")}
                </span>
                <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[min(92vw,22rem)] p-2"
            aria-label={mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
          >
            <div className="border-b border-border pb-1">
              <SelectAllToggle
                checked={modeAllSelected}
                indeterminate={modePartiallySelected}
                selectLabel={dc("closureSelectAll")}
                clearLabel={dc("closureClearSelection")}
                onToggle={toggleModeSelectAll}
              />
            </div>
            <div className="max-h-64 overflow-y-auto pt-1">
              {mode === "category"
                ? categories.map((c) =>
                    checkboxRow(
                      c.id,
                      importedText(c.name, lang) || dc("unnamedRoom"),
                      checkedCategoryIds.has(c.id),
                      (checked) => {
                        setCheckedCategoryIds((prev) => toggleChecked(prev, c.id, checked));
                        if (checked) setCategoryId(c.id);
                      },
                    ),
                  )
                : rooms.map((r) =>
                    checkboxRow(
                      r.id,
                      r.label || dc("unnamedRoom"),
                      checkedRoomIds.has(r.id),
                      (checked) => {
                        setCheckedRoomIds((prev) => toggleChecked(prev, r.id, checked));
                        if (checked) setRoomId(r.id);
                      },
                    ),
                  )}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {canWrite && (
        <section
          aria-label={dc("closeRooms")}
          className="mt-4 space-y-3 rounded-2xl border border-border bg-background/50 p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="me-auto flex items-center gap-2 text-sm font-bold">
              <CalendarOff aria-hidden className="size-4" />
              {dc("closeRooms")}
            </h3>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {formatNumber(lang, closureTargets.length)} {dc("closureSelectedCount")} ·{" "}
              {formatNumber(lang, affectedRoomIds.size)} {dc("closureAffectedRooms")}
            </span>
          </div>
          {checkboxRow("all", dc("closureAll"), allRooms, setAllRooms)}
          <FieldError id="calendar-closure-room-error" message={closureErrors["roomId"]} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-sm">
              {dc("closedFrom")}
              <input
                type="date"
                className={inputCls}
                value={closureStart}
                onChange={(e) => setClosureStart(e.target.value)}
              />
              <FieldError id="calendar-closure-start-error" message={closureErrors["startDate"]} />
            </label>
            <label className="text-sm">
              {dc("reopenDate")}
              <input
                type="date"
                className={inputCls}
                value={closureEnd}
                onChange={(e) => setClosureEnd(e.target.value)}
              />
              <FieldError id="calendar-closure-end-error" message={closureErrors["endDate"]} />
            </label>
            <label className="text-sm">
              {bc("adm.inv.reason")}
              <input
                autoComplete="off"
                maxLength={300}
                className={inputCls}
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
              />
              <FieldError id="calendar-closure-reason-error" message={closureErrors["reason"]} />
            </label>
          </div>
          {conflictRows.length > 0 && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm"
            >
              <p className="font-medium">{dc("closureBookingConflict")}</p>
              <p className="text-muted-foreground">{dc("closureConflictHint")}</p>
              <ul className="space-y-1">
                {conflictRows.map(({ target, reservations }) => (
                  <li key={`${target.scope}-${target.id}`}>
                    {target.label}:{" "}
                    {reservations
                      .map((r) => `${r.reference} (${r.checkIn} → ${r.checkOut})`)
                      .join("، ")}
                  </li>
                ))}
              </ul>
              {closureTargets.length > conflictRows.length && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={closing}
                  onClick={() => void submitClosure(true)}
                >
                  {dc("closureCloseNonConflicting")}
                </Button>
              )}
            </div>
          )}
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={closing} onClick={() => void submitClosure()}>
              <CalendarOff aria-hidden />
              {dc("closeRooms")}
            </Button>
          </div>
        </section>
      )}

      {mode === "category" && (
        <p className="mt-4 text-sm leading-6 text-muted-foreground">{dc("calendarCountHint")}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {(["available", "partial", "booked", "closed", "out_of_service"] as const).map((status) => (
          <span key={status} className="flex items-center gap-1.5">
            <span
              aria-hidden
              data-status-dot={status}
              className={`size-2.5 shrink-0 rounded-full ring-1 ${STATUS_DOT[status]}`}
            />
            {statusLabel(status)}
          </span>
        ))}
      </div>

      <div className="availability-calendar mt-4 overflow-x-auto">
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
          className="mx-auto w-full max-w-xl bg-transparent p-1 [--cell-size:2.9rem] min-[420px]:[--cell-size:3.4rem] sm:p-2 sm:[--cell-size:3.8rem]"
          classNames={{
            caption_label: "text-base font-semibold tracking-tight",
            weekday: "pb-2 text-xs font-medium text-muted-foreground",
            week: "mt-1 flex w-full gap-1",
            today: "[&_button]:font-bold [&_button]:text-copper",
            outside: "text-muted-foreground opacity-40",
            selected:
              "[&_button]:!bg-primary [&_button]:!text-primary-foreground [&_button]:shadow-sm",
          }}
          modifiers={{
            available: hasStatus("available"),
            partial: hasStatus("partial"),
            booked: hasStatus("booked"),
            closed: hasStatus("closed"),
            outOfService: hasStatus("out_of_service"),
          }}
          modifiersClassNames={{
            available: STATUS_CELL.available,
            partial: STATUS_CELL.partial,
            booked: STATUS_CELL.booked,
            closed: STATUS_CELL.closed,
            outOfService: STATUS_CELL.out_of_service,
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
                  <span className="text-sm font-semibold leading-none tabular-nums">
                    {props.day.date.getDate()}
                  </span>
                  {categoryDay && (
                    <span
                      dir="ltr"
                      className="text-[11px] font-medium leading-none tabular-nums opacity-75"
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
          className="mx-auto mt-4 grid max-w-xl gap-3 border-t border-border pt-4 text-sm sm:grid-cols-[1fr_auto] sm:items-center"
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
            <p className="text-start sm:text-end">
              <bdi dir="ltr" className="block text-lg font-semibold tabular-nums">
                {formatNumber(lang, selectedCategoryDay.freeRooms)} /{" "}
                {formatNumber(lang, selectedCategoryDay.totalRooms)}
              </bdi>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {freeOfTotal(selectedCategoryDay)}
              </span>
            </p>
          )}
        </section>
      )}
    </Panel>
  );
}

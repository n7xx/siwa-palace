import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, addMonths, format, parseISO, startOfMonth, type Locale } from "date-fns";
import {
  CalendarDays,
  CalendarOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/admin/DashboardUI";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { canonicalRoomCategories, groupAllRoomsForClosure } from "@/lib/room-categories";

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
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition hover:bg-secondary/70 has-[:checked]:bg-copper/10">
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

// Legend dots and day cells share one explicit inline status palette.
// Inline styles are deliberate: dashboard utility CSS has failed to reach
// these classes in production, leaving hollow legend dots and uncolored
// days. Available green, partial orange, booked red, closed gray, dark
// out of service, identical in the legend and on every day cell.
const STATUS_STYLE: Record<
  CalendarDayStatus,
  { backgroundColor: string; borderColor: string; color: string }
> = {
  available: { backgroundColor: "#bbf7d0", borderColor: "#16a34a", color: "#052e16" },
  partial: { backgroundColor: "#fed7aa", borderColor: "#ea580c", color: "#431407" },
  booked: { backgroundColor: "#fecaca", borderColor: "#dc2626", color: "#450a0a" },
  closed: { backgroundColor: "#d4d4d8", borderColor: "#71717a", color: "#18181b" },
  out_of_service: { backgroundColor: "#27272a", borderColor: "#52525b", color: "#fafafa" },
};

const STATUS_DOT_STYLE: Record<
  CalendarDayStatus,
  { backgroundColor: string; borderColor: string }
> = {
  available: { backgroundColor: "#22c55e", borderColor: "#15803d" },
  partial: { backgroundColor: "#f97316", borderColor: "#c2410c" },
  booked: { backgroundColor: "#ef4444", borderColor: "#b91c1c" },
  closed: { backgroundColor: "#a1a1aa", borderColor: "#52525b" },
  out_of_service: { backgroundColor: "#52525b", borderColor: "#e4e4e7" },
};

const GRID_COLUMNS = "repeat(7, minmax(0, 1fr))";
const STATUS_ORDER = ["available", "partial", "booked", "closed", "out_of_service"] as const;

export function AvailabilityStatusLegend({
  statusLabel,
  pastLabel,
}: {
  statusLabel: (status: CalendarDayStatus) => string;
  pastLabel?: string;
}) {
  return (
    <div
      data-testid="availability-status-legend"
      style={{
        display: "flex",
        flexWrap: "wrap",
        columnGap: 8,
        rowGap: 8,
        fontSize: 12,
        fontWeight: 700,
        lineHeight: 1.4,
      }}
    >
      {STATUS_ORDER.map((status) => (
        <span
          key={status}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            whiteSpace: "nowrap",
            padding: "6px 10px",
            borderRadius: 999,
            border: "1px solid rgba(161,161,170,0.35)",
            backgroundColor: "rgba(161,161,170,0.08)",
          }}
        >
          <span
            aria-hidden
            data-status-dot={status}
            style={{
              ...STATUS_DOT_STYLE[status],
              display: "inline-block",
              width: 16,
              height: 16,
              minWidth: 16,
              borderRadius: 999,
              borderWidth: 1,
              borderStyle: "solid",
              boxSizing: "border-box",
              flexShrink: 0,
            }}
          />
          {statusLabel(status)}
        </span>
      ))}
      {pastLabel ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            whiteSpace: "nowrap",
            padding: "6px 10px",
            borderRadius: 999,
            border: "1px solid rgba(161,161,170,0.35)",
            backgroundColor: "rgba(161,161,170,0.08)",
          }}
        >
          <span
            aria-hidden
            data-status-dot="past"
            style={{
              backgroundColor: "#71717a",
              borderColor: "#3f3f46",
              display: "inline-block",
              width: 16,
              height: 16,
              minWidth: 16,
              borderRadius: 999,
              borderWidth: 1,
              borderStyle: "solid",
              boxSizing: "border-box",
              flexShrink: 0,
              opacity: 0.65,
            }}
          />
          {pastLabel}
        </span>
      ) : null}
    </div>
  );
}

type AvailabilityGridDay = CategoryCalendarDay | RoomCalendarDay;

/**
 * Hand-built month grid. DayPicker renders a table whose weekday and
 * week rows depended on dashboard utility CSS; when that CSS did not
 * reach the page the weekday headers stacked full-width and the day
 * cells became oversized uncolored rows. Every structural property
 * here is inline (explicit seven-column grid, cell min-height and
 * status background) so the calendar cannot collapse that way again.
 */
export function AvailabilityMonthGrid({
  month,
  selectedDate,
  today,
  dir,
  locale,
  dayByDate,
  categoryDayByDate,
  statusLabel,
  freeOfTotal,
  dayLabel,
  previousMonthLabel,
  nextMonthLabel,
  onSelectDate,
  onMonthChange,
  pastLabel,
  rangeStart,
  rangeEnd,
  selectable = false,
  onRangeStart,
  onRangeExtend,
  onRangeEnd,
}: {
  month: Date;
  selectedDate: string;
  today: string;
  dir: "rtl" | "ltr";
  locale: Locale;
  dayByDate: Map<string, AvailabilityGridDay>;
  categoryDayByDate: Map<string, CategoryCalendarDay>;
  statusLabel: (status: CalendarDayStatus) => string;
  freeOfTotal: (day: CategoryCalendarDay) => string;
  dayLabel: (date: string) => string;
  previousMonthLabel: string;
  nextMonthLabel: string;
  onSelectDate: (date: string) => void;
  onMonthChange: (month: Date) => void;
  pastLabel?: string;
  rangeStart?: string;
  rangeEnd?: string;
  selectable?: boolean;
  onRangeStart?: (date: string) => void;
  onRangeExtend?: (date: string) => void;
  onRangeEnd?: () => void;
}) {
  const weekStartsOn = locale.options?.weekStartsOn ?? 0;
  const firstOfMonth = startOfMonth(month);
  const leadingDays = (firstOfMonth.getDay() - weekStartsOn + 7) % 7;
  const gridStart = addDays(firstOfMonth, -leadingDays);
  const daysInMonth = addMonths(firstOfMonth, 1).getTime() - firstOfMonth.getTime();
  const cellCount = Math.ceil((leadingDays + Math.round(daysInMonth / 86400000)) / 7) * 7;
  const cells = Array.from({ length: cellCount }, (_, index) => addDays(gridStart, index));
  const weekdays = cells.slice(0, 7);
  const monthKey = format(month, "yyyy-MM");
  const PreviousIcon = dir === "rtl" ? ChevronRight : ChevronLeft;
  const NextIcon = dir === "rtl" ? ChevronLeft : ChevronRight;
  const navButtonStyle = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 44,
    height: 44,
    minWidth: 44,
    borderRadius: 999,
    border: "1px solid rgba(161,161,170,0.45)",
    backgroundColor: "rgba(161,161,170,0.10)",
    color: "inherit",
    cursor: "pointer",
    boxShadow: "0 10px 24px -16px rgba(0,0,0,0.8)",
  } as const;

  return (
    <div
      data-testid="availability-month-grid"
      dir={dir}
      style={{ width: "100%", maxWidth: 640, marginInline: "auto", boxSizing: "border-box" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 8,
        }}
      >
        <button
          type="button"
          aria-label={previousMonthLabel}
          title={previousMonthLabel}
          style={navButtonStyle}
          onClick={() => onMonthChange(addMonths(month, -1))}
        >
          <PreviousIcon aria-hidden size={18} />
        </button>
        <div
          style={{ fontSize: 18, fontWeight: 800, textAlign: "center", letterSpacing: "-0.01em" }}
        >
          {format(month, "MMMM yyyy", { locale })}
        </div>
        <button
          type="button"
          aria-label={nextMonthLabel}
          title={nextMonthLabel}
          style={navButtonStyle}
          onClick={() => onMonthChange(addMonths(month, 1))}
        >
          <NextIcon aria-hidden size={18} />
        </button>
      </div>
      <div
        data-testid="availability-weekday-row"
        style={{
          display: "grid",
          gridTemplateColumns: GRID_COLUMNS,
          gap: 4,
          width: "100%",
          boxSizing: "border-box",
        }}
      >
        {weekdays.map((date) => (
          <div
            key={date.toISOString()}
            style={{
              minWidth: 0,
              paddingBottom: 6,
              textAlign: "center",
              fontSize: 12,
              fontWeight: 600,
              opacity: 0.75,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {format(date, "EEE", { locale })}
          </div>
        ))}
      </div>
      <div
        data-testid="availability-day-grid"
        style={{
          display: "grid",
          gridTemplateColumns: GRID_COLUMNS,
          gap: 4,
          width: "100%",
          boxSizing: "border-box",
        }}
      >
        {cells.map((date) => {
          const iso = format(date, "yyyy-MM-dd");
          const inMonth = iso.startsWith(monthKey);
          const day = inMonth ? dayByDate.get(iso) : undefined;
          const categoryDay = inMonth ? categoryDayByDate.get(iso) : undefined;
          const selected = iso === selectedDate;
          const isPast = iso < today;
          const rangeLow =
            rangeStart && rangeEnd ? (rangeStart < rangeEnd ? rangeStart : rangeEnd) : rangeStart;
          const rangeHigh =
            rangeStart && rangeEnd ? (rangeStart < rangeEnd ? rangeEnd : rangeStart) : rangeEnd;
          const inRange = Boolean(rangeLow && rangeHigh && iso >= rangeLow && iso <= rangeHigh);
          const detail = isPast
            ? (pastLabel ?? "")
            : day
              ? categoryDay
                ? `${statusLabel(day.status)} · ${freeOfTotal(categoryDay)}`
                : statusLabel(day.status)
              : "";
          const label = `${dayLabel(iso)}${detail ? ` · ${detail}` : ""}`;
          return (
            <button
              key={iso}
              type="button"
              data-date={iso}
              data-status={isPast ? "past" : day?.status}
              data-past={isPast || undefined}
              data-in-range={inRange || undefined}
              disabled={isPast}
              aria-label={label}
              aria-pressed={selected || inRange}
              aria-current={iso === today ? "date" : undefined}
              title={label}
              onPointerDown={(event) => {
                if (!selectable || isPast || (event.button ?? 0) !== 0) return;
                event.preventDefault();
                onRangeStart?.(iso);
              }}
              onPointerEnter={() => {
                if (selectable && !isPast) onRangeExtend?.(iso);
              }}
              onPointerUp={() => {
                if (selectable && !isPast) onRangeEnd?.();
              }}
              onClick={(event) => {
                if (!isPast && event.detail === 0) onSelectDate(iso);
                else if (!selectable && !isPast) onSelectDate(iso);
              }}
              style={{
                ...(isPast
                  ? {
                      backgroundColor: "#e4e4e7",
                      borderColor: "#a1a1aa",
                      color: "#52525b",
                    }
                  : day
                    ? STATUS_STYLE[day.status]
                    : {
                        backgroundColor: "transparent",
                        borderColor: "transparent",
                        color: "inherit",
                      }),
                color: isPast ? "#52525b" : day ? STATUS_STYLE[day.status].color : "#a1a1aa",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 2,
                width: "100%",
                minWidth: 0,
                minHeight: 54,
                padding: "6px 2px",
                borderRadius: 8,
                borderWidth: 1,
                borderStyle: "solid",
                boxSizing: "border-box",
                cursor: isPast ? "not-allowed" : "pointer",
                touchAction: selectable && !isPast ? "none" : undefined,
                userSelect: selectable ? "none" : undefined,
                opacity: isPast ? 0.65 : inMonth ? 1 : 0.55,
                fontWeight: selected || inRange || iso === today ? 800 : 600,
                textDecoration:
                  !isPast && day?.status === "out_of_service"
                    ? "line-through"
                    : iso === today
                      ? "underline"
                      : "none",
                outline: selected || inRange ? "3px solid #d97706" : "none",
                outlineOffset: selected || inRange ? -3 : 0,
                boxShadow: selected || inRange ? "inset 0 0 0 2px #ffffff" : "none",
              }}
            >
              <span style={{ fontSize: 14, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                {date.getDate()}
              </span>
              {categoryDay && !isPast ? (
                <span
                  dir="ltr"
                  style={{
                    fontSize: 11,
                    lineHeight: 1,
                    fontWeight: 600,
                    fontVariantNumeric: "tabular-nums",
                    opacity: 0.85,
                  }}
                >
                  {categoryDay.freeRooms}/{categoryDay.totalRooms}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Monthly availability calendar for Rooms & inventory: one compact
 * month with the dashboard room type / room selector, availability
 * counts and closure controls.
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
  // Closure selection must offer every physical room that exists, including
  // rooms still attached to legacy or archived categories. Filtering this
  // list to canonical categories hid most rooms from the droplist.
  const rooms = data.rooms;
  const [mode, setMode] = useState<"category" | "room">("category");
  const [categoryId, setCategoryId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [checkedCategoryIds, setCheckedCategoryIds] = useState<Set<string>>(new Set());
  const [checkedRoomIds, setCheckedRoomIds] = useState<Set<string>>(new Set());
  const [roomSearch, setRoomSearch] = useState("");
  const [allRooms, setAllRooms] = useState(false);
  const [closureStart, setClosureStart] = useState("");
  const [closureEnd, setClosureEnd] = useState("");
  const [closureReason, setClosureReason] = useState("");
  const [closureErrors, setClosureErrors] = useState<Record<string, string>>({});
  const [closing, setClosing] = useState(false);
  const [month, setMonth] = useState<Date>(() => parseISO(`${todayISO().slice(0, 7)}-01`));
  const [selectedDate, setSelectedDate] = useState<string>(() => todayISO());
  const [rangeAnchor, setRangeAnchor] = useState("");
  const [rangeFocus, setRangeFocus] = useState("");
  const [rangeDragging, setRangeDragging] = useState(false);
  const [awaitingRangeEnd, setAwaitingRangeEnd] = useState(false);
  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const rangeDraggingRef = useRef(false);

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
    (day) => day.date >= todayISO() && (day.status === "available" || day.status === "partial"),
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
  const roomGroups = groupAllRoomsForClosure(data.categories, rooms, roomSearch, (category) =>
    [importedText(category.name, lang), ...Object.values(category.name)].join(" "),
  );
  const visibleRooms = roomGroups.flatMap((group) => group.rooms);
  const modeItems = mode === "category" ? categories : visibleRooms;
  const modeChecked = mode === "category" ? checkedCategoryIds : checkedRoomIds;
  const visibleCheckedCount = modeItems.filter((item) => modeChecked.has(item.id)).length;
  const modeAllSelected = modeItems.length > 0 && visibleCheckedCount === modeItems.length;
  const modePartiallySelected = !modeAllSelected && visibleCheckedCount > 0;
  const toggleModeSelectAll = () => {
    if (mode === "category") {
      setCheckedCategoryIds(modeAllSelected ? new Set() : new Set(categories.map((c) => c.id)));
      if (!modeAllSelected && categories[0]) setCategoryId(categories[0].id);
    } else {
      setCheckedRoomIds((previous) => {
        const next = new Set(previous);
        for (const room of visibleRooms) {
          if (modeAllSelected) next.delete(room.id);
          else next.add(room.id);
        }
        return next;
      });
      if (!modeAllSelected && visibleRooms[0]) setRoomId(visibleRooms[0].id);
    }
  };
  const openClosureForRange = (first: string, last: string) => {
    const start = first < last ? first : last;
    const endNight = first < last ? last : first;
    setRangeAnchor(start);
    setRangeFocus(endNight);
    setClosureStart(start);
    setClosureEnd(format(addDays(parseISO(endNight), 1), "yyyy-MM-dd"));
    setClosureErrors({});
    setClosureModalOpen(true);
  };
  const beginRange = (date: string) => {
    if (!canWrite || date < todayISO()) return;
    setSelectedDate(date);
    setRangeAnchor(date);
    setRangeFocus(date);
    setAwaitingRangeEnd(false);
    rangeDraggingRef.current = true;
    setRangeDragging(true);
  };
  const extendRange = (date: string) => {
    if (!rangeDraggingRef.current || date < todayISO()) return;
    setSelectedDate(date);
    setRangeFocus(date);
  };
  const finishRange = () => {
    if (!rangeDraggingRef.current) return;
    rangeDraggingRef.current = false;
    setRangeDragging(false);
    if (rangeAnchor && rangeFocus) openClosureForRange(rangeAnchor, rangeFocus);
  };
  useEffect(() => {
    if (!rangeDragging) return;
    const finish = () => finishRange();
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  });
  const selectDate = (date: string) => {
    if (date < todayISO()) return;
    setSelectedDate(date);
    if (!date.startsWith(monthKey)) setMonth(parseISO(`${date.slice(0, 7)}-01`));
    if (!canWrite) return;
    if (awaitingRangeEnd && rangeAnchor) {
      setAwaitingRangeEnd(false);
      openClosureForRange(rangeAnchor, date);
    } else {
      setRangeAnchor(date);
      setRangeFocus(date);
      setAwaitingRangeEnd(true);
    }
  };
  const submitClosure = async (onlyNonConflicting = false) => {
    if (closing) return;
    const local: Record<string, string> = {};
    if (!closureTargets.length) local["roomId"] = dc("closureSelectOne");
    if (!closureStart || closureStart < todayISO()) local["startDate"] = dc("calPast");
    if (!closureEnd || closureEnd <= closureStart)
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
        setRangeAnchor("");
        setRangeFocus("");
        setClosureModalOpen(false);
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
      className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition hover:bg-secondary/70 has-[:checked]:bg-copper/10"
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

  const modeToggle = (
    <div
      className="grid grid-cols-2 gap-1.5 rounded-full border border-border/80 bg-muted/60 p-1.5 shadow-inner"
      role="group"
    >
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
          disabled={value === "room" ? data.rooms.length === 0 : categories.length === 0}
          onClick={() => setMode(value)}
          className={
            mode === value
              ? "min-h-11 rounded-full border border-copper/50 bg-gradient-to-br from-primary to-copper font-extrabold text-primary-foreground shadow-md"
              : "min-h-11 rounded-full border border-transparent font-bold text-muted-foreground transition hover:bg-card hover:text-foreground"
          }
        >
          {text}
        </Button>
      ))}
    </div>
  );
  const targetDroplist = (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="min-h-12 w-full justify-between gap-3 rounded-full border-copper/35 px-5 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper/70 hover:shadow-md sm:w-80"
          aria-label={mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
        >
          <span className="min-w-0 truncate text-start">
            {mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="rounded-full border border-copper/30 bg-copper/10 px-2.5 py-1 text-xs font-extrabold tabular-nums text-copper">
              {formatNumber(lang, modeChecked.size)} {dc("closureSelectedCount")}
            </span>
            <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="z-[60] w-[min(92vw,22rem)] rounded-[1.5rem] border-border/80 p-3 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.8)]"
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
        {mode === "room" && (
          <label className="relative mt-2 block">
            <span className="sr-only">{dc("roomSearchPlaceholder")}</span>
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={roomSearch}
              onChange={(event) => setRoomSearch(event.target.value)}
              placeholder={dc("roomSearchPlaceholder")}
              className="min-h-11 w-full rounded-full border border-border bg-background/70 py-2 pe-4 ps-10 text-sm font-semibold outline-none transition placeholder:text-muted-foreground focus:border-copper/60 focus:ring-2 focus:ring-copper/25"
            />
          </label>
        )}
        <div
          className="max-h-80 overflow-y-auto overscroll-contain pt-1"
          data-testid={mode === "room" ? "closure-all-rooms-droplist" : undefined}
        >
          {mode === "category" ? (
            categories.map((c) =>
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
          ) : roomGroups.length ? (
            roomGroups.map((group) => {
              const groupName = group.category
                ? importedText(group.category.name, lang) || dc("unnamedRoom")
                : dc("unnamedRoom");
              return (
                <section
                  key={group.category?.id ?? "missing-category"}
                  aria-label={groupName}
                  className="py-1"
                >
                  <div className="sticky top-0 z-10 flex items-center gap-2 bg-popover/95 px-3 py-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground backdrop-blur">
                    <span className="min-w-0 flex-1 truncate">{groupName}</span>
                    {group.legacy && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 normal-case tracking-normal text-amber-700 dark:text-amber-300">
                        {dc("legacyRoom")}
                      </span>
                    )}
                    <span className="tabular-nums">{formatNumber(lang, group.rooms.length)}</span>
                  </div>
                  {group.rooms.map((r) =>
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
                </section>
              );
            })
          ) : (
            <p className="px-3 py-6 text-center text-sm font-semibold text-muted-foreground">
              {dc("noRoomsMatch")}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );

  if (categories.length === 0 && rooms.length === 0) return null;

  return (
    <Panel title={dc("availabilityCalendar")} icon={CalendarDays}>
      <p className="rounded-2xl border border-copper/25 bg-gradient-to-br from-copper/10 to-secondary/50 px-4 py-3 text-sm font-semibold text-muted-foreground">
        {dc("availabilityCalendarHint")}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {modeToggle}
        <p
          role="status"
          className="ms-auto rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm font-extrabold shadow-sm"
        >
          {freeDays} {dc("calendarFreeDays")}
        </p>
      </div>

      <div className="mt-4">{targetDroplist}</div>

      {canWrite && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[1.5rem] border border-copper/25 bg-gradient-to-br from-copper/10 to-background/60 p-4 shadow-sm">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            {dc("calendarSelectRangeHint")}
          </p>
          <Button
            type="button"
            size="sm"
            className="min-h-11 rounded-full bg-gradient-to-br from-primary to-copper px-5 font-extrabold shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            onClick={() => {
              const first = selectedDate >= todayISO() ? selectedDate : todayISO();
              openClosureForRange(first, first);
            }}
          >
            <CalendarOff aria-hidden />
            {dc("closeRooms")}
          </Button>
        </div>
      )}

      {mode === "category" && (
        <p className="mt-4 text-sm leading-6 text-muted-foreground">{dc("calendarCountHint")}</p>
      )}
      <div className="mt-3 text-muted-foreground">
        <AvailabilityStatusLegend statusLabel={statusLabel} pastLabel={dc("calPast")} />
      </div>

      <div className="availability-calendar mt-4">
        <AvailabilityMonthGrid
          month={month}
          selectedDate={selectedDate}
          today={todayISO()}
          dir={lang === "ar" ? "rtl" : "ltr"}
          locale={locale}
          dayByDate={dayByDate}
          categoryDayByDate={mode === "category" ? categoryDayByDate : new Map()}
          statusLabel={statusLabel}
          freeOfTotal={freeOfTotal}
          dayLabel={(date) => formatDate(date, lang)}
          previousMonthLabel={dc("previousMonth")}
          nextMonthLabel={dc("nextMonth")}
          pastLabel={dc("calPast")}
          rangeStart={rangeAnchor}
          rangeEnd={rangeFocus}
          selectable={canWrite}
          onRangeStart={beginRange}
          onRangeExtend={extendRange}
          onRangeEnd={finishRange}
          onSelectDate={selectDate}
          onMonthChange={(nextMonth) => {
            setMonth(nextMonth);
            const nextKey = format(nextMonth, "yyyy-MM");
            const today = todayISO();
            if (nextKey === today.slice(0, 7)) setSelectedDate(today);
            else if (nextKey > today.slice(0, 7)) setSelectedDate(`${nextKey}-01`);
          }}
        />
      </div>

      {selectedDay && selectedDate >= todayISO() && (
        <section
          aria-label={dc("calendarSelectedDay")}
          className="mx-auto mt-5 grid max-w-xl gap-3 rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-secondary/50 p-4 text-sm shadow-sm sm:grid-cols-[1fr_auto] sm:items-center sm:p-5"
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
              <p className="mt-3 flex flex-wrap gap-2 font-semibold text-muted-foreground [&>span]:rounded-full [&>span]:border [&>span]:border-border/70 [&>span]:bg-background/60 [&>span]:px-3 [&>span]:py-1.5">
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
              <bdi dir="ltr" className="block text-2xl font-extrabold tabular-nums">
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

      <Dialog open={closureModalOpen} onOpenChange={setClosureModalOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.75rem] border-border/80 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-md">
                <CalendarOff aria-hidden className="size-5" />
              </span>
              {dc("closeRooms")}
            </DialogTitle>
            <DialogDescription>
              {closureStart && closureEnd
                ? `${formatDate(closureStart, lang)} → ${formatDate(format(addDays(parseISO(closureEnd), -1), "yyyy-MM-dd"), lang)}`
                : dc("calendarSelectRangeHint")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              {modeToggle}
              <span className="ms-auto text-sm text-muted-foreground" aria-live="polite">
                {formatNumber(lang, closureTargets.length)} {dc("closureSelectedCount")} ·{" "}
                {formatNumber(lang, affectedRoomIds.size)} {dc("closureAffectedRooms")}
              </span>
            </div>
            {targetDroplist}
            {checkboxRow("all", dc("closureAll"), allRooms, setAllRooms)}
            <FieldError id="calendar-closure-room-error" message={closureErrors["roomId"]} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-sm">
                {dc("closedFrom")}
                <input
                  type="date"
                  className={inputCls}
                  value={closureStart}
                  min={todayISO()}
                  onChange={(e) => {
                    setClosureStart(e.target.value);
                    setRangeAnchor(e.target.value);
                  }}
                />
                <FieldError
                  id="calendar-closure-start-error"
                  message={closureErrors["startDate"]}
                />
              </label>
              <label className="text-sm">
                {dc("reopenDate")}
                <input
                  type="date"
                  className={inputCls}
                  value={closureEnd}
                  min={closureStart || todayISO()}
                  onChange={(e) => {
                    setClosureEnd(e.target.value);
                    if (e.target.value)
                      setRangeFocus(format(addDays(parseISO(e.target.value), -1), "yyyy-MM-dd"));
                  }}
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
                className="space-y-2 rounded-2xl border border-destructive/50 bg-destructive/10 p-4 text-sm shadow-sm"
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
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full px-5 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
              onClick={() => setClosureModalOpen(false)}
            >
              {dc("cancel")}
            </Button>
            <Button
              type="button"
              disabled={closing}
              className="min-h-11 rounded-full bg-gradient-to-br from-primary to-copper px-5 font-extrabold shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
              onClick={() => void submitClosure()}
            >
              <CalendarOff aria-hidden />
              {dc("closeRooms")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

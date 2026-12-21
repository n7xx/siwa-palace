import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, addMonths, format, parseISO, startOfMonth, type Locale } from "date-fns";
import {
  BedDouble,
  CalendarDays,
  CalendarOff,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Search,
  TriangleAlert,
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
    <label
      className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border px-3.5 py-2 text-sm transition-colors ${checked || indeterminate ? "border-copper bg-copper/10 font-extrabold text-foreground" : "border-border bg-card font-bold text-foreground/85 hover:border-copper/50"}`}
    >
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-current"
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
        fontSize: 12.5,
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
            gap: 7,
            whiteSpace: "nowrap",
            minHeight: 32,
            padding: "4px 12px",
            borderRadius: 999,
            border: "1px solid rgba(127,127,127,0.35)",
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
            gap: 7,
            whiteSpace: "nowrap",
            minHeight: 32,
            padding: "4px 12px",
            borderRadius: 999,
            border: "1px solid rgba(127,127,127,0.35)",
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
  closedLabel,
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
  closedLabel?: (day: CategoryCalendarDay) => string;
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
    border: "1px solid rgba(127,127,127,0.45)",
    backgroundColor: "transparent",
    color: "inherit",
    cursor: "pointer",
  } as const;

  return (
    <div
      data-testid="availability-month-grid"
      dir={dir}
      style={{ width: "100%", maxWidth: 760, marginInline: "auto", boxSizing: "border-box" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 14,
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
          style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.01em", textAlign: "center" }}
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
          gap: 6,
          width: "100%",
          boxSizing: "border-box",
        }}
      >
        {weekdays.map((date) => (
          <div
            key={date.toISOString()}
            style={{
              minWidth: 0,
              paddingBottom: 8,
              textAlign: "center",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              opacity: 0.7,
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
          gap: 6,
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
                ? `${statusLabel(day.status)} · ${freeOfTotal(categoryDay)}${categoryDay.closedRooms > 0 ? ` · ${closedLabel?.(categoryDay) ?? `${statusLabel("closed")} ${categoryDay.closedRooms}`}` : ""}`
                : statusLabel(day.status)
              : "";
          const label = `${dayLabel(iso)}${detail ? ` · ${detail}` : ""}`;
          return (
            <button
              key={iso}
              type="button"
              data-date={iso}
              data-status={isPast ? "past" : day?.status}
              data-closed-rooms={
                !isPast && categoryDay?.closedRooms ? categoryDay.closedRooms : undefined
              }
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
                padding: "7px 2px",
                borderRadius: 14,
                borderWidth: 1,
                borderStyle: "solid",
                boxSizing: "border-box",
                cursor: isPast ? "not-allowed" : "pointer",
                touchAction: selectable && !isPast ? "none" : undefined,
                userSelect: selectable ? "none" : undefined,
                opacity:
                  isPast || (rangeStart && !rangeEnd && iso < rangeStart)
                    ? 0.4
                    : inMonth
                      ? 1
                      : 0.55,
                fontWeight: selected || inRange || iso === today ? 800 : 600,
                textDecoration:
                  !isPast && day?.status === "out_of_service"
                    ? "line-through"
                    : iso === today
                      ? "underline"
                      : "none",
                outline: selected || inRange ? "3px solid #d97706" : "none",
                outlineOffset: selected || inRange ? -3 : 0,
              }}
            >
              <span style={{ fontSize: 15, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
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
              {categoryDay && !isPast && categoryDay.closedRooms > 0 ? (
                <span
                  data-testid="calendar-closed-badge"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                    maxWidth: "100%",
                    padding: "2px 6px",
                    borderRadius: 999,
                    border: "1px solid #52525b",
                    backgroundColor: "#3f3f46",
                    color: "#ffffff",
                    fontSize: 10,
                    lineHeight: 1.1,
                    fontWeight: 800,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  <CalendarOff aria-hidden size={11} />
                  {closedLabel?.(categoryDay) ??
                    `${statusLabel("closed")} ${categoryDay.closedRooms}`}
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

  const selectedTargetLabel =
    mode === "category"
      ? selectedCategory
        ? importedText(selectedCategory.name, lang) || dc("unnamedRoom")
        : dc("closureSelectTypes")
      : selectedRoom
        ? selectedRoom.label || dc("unnamedRoom")
        : dc("closureSelectRooms");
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
    if (!rangeDraggingRef.current || date < todayISO() || date < rangeAnchor) return;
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
    if (awaitingRangeEnd && rangeAnchor && date >= rangeAnchor) {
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
      className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-sm transition-colors ${checked ? "border-copper bg-copper/10 font-extrabold text-foreground" : "border-border bg-card font-semibold text-foreground/85 hover:border-copper/50"}`}
    >
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-current"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 flex-1 break-words">{label}</span>
      {checked && <CircleCheck size={17} className="shrink-0 text-copper" aria-hidden />}
    </label>
  );

  const modeToggle = (
    <div
      className="grid grid-cols-2 gap-1 rounded-full border border-border bg-card p-1"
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
              ? "min-h-11 rounded-full border border-transparent bg-primary px-4 font-extrabold text-primary-foreground hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-copper"
              : "min-h-11 rounded-full border border-transparent px-4 font-bold text-muted-foreground hover:bg-secondary/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper"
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
          className="min-h-12 w-full justify-between gap-3 rounded-full border-copper/35 bg-card px-4 font-extrabold hover:border-copper hover:bg-copper/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper sm:w-80"
          aria-label={mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
        >
          <span className="min-w-0 truncate text-start">{selectedTargetLabel}</span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="inline-flex min-h-7 items-center rounded-full border border-copper/40 bg-copper/10 px-2.5 text-xs font-extrabold tabular-nums text-copper">
              {formatNumber(lang, modeChecked.size)} {dc("closureSelectedCount")}
            </span>
            <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="z-[60] w-[min(92vw,24rem)] rounded-3xl border-border p-2.5"
        aria-label={mode === "category" ? dc("closureSelectTypes") : dc("closureSelectRooms")}
      >
        <div className="border-b border-border pb-2">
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
              className="min-h-11 w-full rounded-full border border-border bg-card py-2 pe-4 ps-10 text-sm font-semibold outline-none transition placeholder:text-muted-foreground focus:border-copper/60 focus:ring-2 focus:ring-copper/25"
            />
          </label>
        )}
        <div
          className="max-h-80 overflow-y-auto overscroll-contain space-y-1.5 pt-2"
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
                  className="space-y-1.5 py-1"
                >
                  <div className="sticky top-0 z-10 flex items-center gap-2 bg-popover px-3 py-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground backdrop-blur">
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
    <Panel title={dc("availabilityCalendar")} icon={CalendarDays} bodyClassName="p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-4">
        <p className="min-w-0 max-w-3xl flex-1 text-sm leading-6 text-muted-foreground">
          {dc("availabilityCalendarHint")}
          {mode === "category" ? ` ${dc("calendarCountHint")}` : ""}
        </p>
        <p
          role="status"
          className="inline-flex min-h-12 items-center gap-2.5 rounded-2xl border border-emerald-600/35 bg-emerald-500/10 px-4 text-sm font-bold text-emerald-800 dark:text-emerald-200"
        >
          <span className="text-2xl font-extrabold tabular-nums leading-none">
            {formatNumber(lang, freeDays)}
          </span>
          {dc("calendarFreeDays")}
        </p>
      </div>

      <div className="mt-5 rounded-3xl border border-border bg-secondary/30 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          {modeToggle}
          <div className="min-w-0 w-full sm:w-auto sm:flex-1">{targetDroplist}</div>
          {canWrite && (
            <Button
              type="button"
              size="sm"
              className="min-h-12 w-full rounded-full px-5 font-extrabold focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:ms-auto sm:w-auto"
              onClick={() => {
                const first = selectedDate >= todayISO() ? selectedDate : todayISO();
                openClosureForRange(first, first);
              }}
            >
              <CalendarOff aria-hidden />
              {dc("closeRooms")}
            </Button>
          )}
        </div>
        {canWrite && (
          <p className="mt-3 flex items-start gap-2 border-t border-border pt-3 text-sm leading-6 text-muted-foreground">
            <CalendarRange size={17} className="mt-0.5 shrink-0 text-copper" aria-hidden />
            {dc("calendarSelectRangeHint")}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2" aria-label={dc("availabilityCalendar")}>
          {(
            [
              ["available", dc("calAvailable")],
              ["partial", dc("calPartial")],
              ["booked", dc("calBooked")],
              ["closed", dc("calClosed")],
            ] as const
          ).map(([status, label]) => (
            <span
              key={status}
              className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-xs font-bold text-foreground"
            >
              <span
                aria-hidden
                className="size-2.5 rounded-full border"
                style={STATUS_DOT_STYLE[status]}
              />
              {label}
              <bdi className="font-extrabold tabular-nums">
                {formatNumber(
                  lang,
                  currentMonthDays.filter(
                    (day) =>
                      day.date >= todayISO() &&
                      (status === "closed" && mode === "category"
                        ? categoryDayByDate.get(day.date)?.closedRooms
                        : day.status === status),
                  ).length,
                )}
              </bdi>
            </span>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-3xl border border-border bg-card px-4 py-3 text-foreground">
        <AvailabilityStatusLegend statusLabel={statusLabel} pastLabel={dc("calPast")} />
      </div>

      <div className="availability-calendar mt-4 rounded-3xl border border-border bg-secondary/20 p-3 sm:p-5">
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
          closedLabel={(day) =>
            dc("calendarClosedRooms").replace("{count}", formatNumber(lang, day.closedRooms))
          }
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
          className="mx-auto mt-4 grid max-w-3xl gap-4 overflow-hidden rounded-[1.75rem] border border-border bg-card text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        >
          <div className="p-5">
            <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.18em] text-copper">
              {dc("calendarSelectedDay")}
            </p>
            <p className="mt-1.5 flex flex-wrap items-center gap-2.5 text-xl font-extrabold text-foreground">
              <bdi>{formatDate(selectedDate, lang)}</bdi>
              <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-2.5 text-xs font-extrabold">
                <span
                  aria-hidden
                  className="size-2.5 rounded-full border"
                  style={STATUS_DOT_STYLE[selectedDay.status]}
                />
                {statusLabel(selectedDay.status)}
              </span>
            </p>
            {selectedCategoryDay && (
              <p className="mt-3.5 flex flex-wrap gap-2">
                <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-3 text-xs font-bold text-foreground">
                  <BedDouble size={14} className="text-copper" aria-hidden />
                  {dc("calendarBookedRooms").replace(
                    "{count}",
                    formatNumber(lang, selectedCategoryDay.bookedRooms),
                  )}
                </span>
                <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-3 text-xs font-bold text-foreground">
                  <CalendarOff size={14} className="text-copper" aria-hidden />
                  {dc("calendarClosedRooms").replace(
                    "{count}",
                    formatNumber(lang, selectedCategoryDay.closedRooms),
                  )}
                </span>
                {selectedCategoryDay.outOfServiceRooms > 0 && (
                  <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-3 text-xs font-bold text-foreground">
                    <TriangleAlert size={14} className="text-copper" aria-hidden />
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
            <p className="border-t border-border bg-secondary/30 p-5 text-start sm:border-s sm:border-t-0 sm:text-end">
              <bdi
                dir="ltr"
                className="block text-3xl font-extrabold leading-none tabular-nums text-foreground"
              >
                {formatNumber(lang, selectedCategoryDay.freeRooms)} /{" "}
                {formatNumber(lang, selectedCategoryDay.totalRooms)}
              </bdi>
              <span className="mt-1.5 block text-xs font-bold text-muted-foreground">
                {freeOfTotal(selectedCategoryDay)}
              </span>
            </p>
          )}
        </section>
      )}

      <Dialog open={closureModalOpen} onOpenChange={setClosureModalOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.75rem] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5 text-xl font-extrabold">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-copper/30 bg-copper/10 text-copper">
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
          <div className="space-y-4">
            <div className="rounded-3xl border border-border bg-secondary/30 p-4">
              <div className="flex flex-wrap items-center gap-3">
                {modeToggle}
                <span
                  className="ms-auto inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground"
                  aria-live="polite"
                >
                  {formatNumber(lang, closureTargets.length)} {dc("closureSelectedCount")} ·{" "}
                  {formatNumber(lang, affectedRoomIds.size)} {dc("closureAffectedRooms")}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {targetDroplist}
                {checkboxRow("all", dc("closureAll"), allRooms, setAllRooms)}
              </div>
            </div>
            <FieldError id="calendar-closure-room-error" message={closureErrors["roomId"]} />
            <div className="grid grid-cols-1 gap-3 rounded-3xl border border-border bg-secondary/30 p-4 sm:grid-cols-3">
              <label className="block text-sm font-bold text-foreground">
                {dc("closedFrom")}
                <input
                  type="date"
                  lang="ar-EG"
                  className={inputCls + " mt-1.5"}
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
              <label className="block text-sm font-bold text-foreground">
                {dc("reopenDate")}
                <input
                  type="date"
                  lang="ar-EG"
                  className={inputCls + " mt-1.5"}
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
              <label className="block text-sm font-bold text-foreground">
                {bc("adm.inv.reason")}
                <input
                  autoComplete="off"
                  maxLength={300}
                  className={inputCls + " mt-1.5"}
                  value={closureReason}
                  onChange={(e) => setClosureReason(e.target.value)}
                />
                <FieldError id="calendar-closure-reason-error" message={closureErrors["reason"]} />
              </label>
            </div>
            {conflictRows.length > 0 && (
              <div
                role="alert"
                className="space-y-3 rounded-3xl border border-destructive/50 bg-destructive/10 p-4 text-sm"
              >
                <p className="flex items-center gap-2 font-extrabold text-foreground">
                  <TriangleAlert size={18} className="shrink-0 text-destructive" aria-hidden />
                  {dc("closureBookingConflict")}
                </p>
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
          <DialogFooter className="rounded-3xl border border-border bg-card p-3 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full px-5 font-extrabold focus-visible:ring-2 focus-visible:ring-copper"
              onClick={() => setClosureModalOpen(false)}
            >
              {dc("cancel")}
            </Button>
            <Button
              type="button"
              className="min-h-11 rounded-full px-5 font-extrabold focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2"
              disabled={closing}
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

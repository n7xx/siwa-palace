import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import type { DateRange } from "react-day-picker";
import { CalendarDays, RotateCcw, ArrowRight } from "lucide-react";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { useBooking } from "@/lib/booking/db";
import {
  addCalendarDays,
  calendarAvailability,
  calendarBookedRooms,
  calendarStayAvailable,
  todayISO,
} from "@/lib/booking/engine";
import { useI18n, pick } from "@/lib/i18n";
import { useBc } from "@/lib/booking/copy";
import { useCalendarCopy, useCalendarLocale } from "@/lib/booking/calendar-copy";
import { useIsMobile } from "@/hooks/use-mobile";

interface Props {
  categoryId: string;
  checkIn?: string;
  checkOut?: string;
  rooms?: number;
  adults?: number;
  children?: number;
  onChange?: (checkIn: string, checkOut: string) => void;
}

export function RoomAvailabilityCalendar({
  categoryId,
  checkIn,
  checkOut,
  rooms = 1,
  adults,
  children = 0,
  onChange,
}: Props) {
  const mobile = useIsMobile();
  const { data } = useBooking();
  const { lang } = useI18n();
  const c = useCalendarCopy();
  const bc = useBc();
  const locale = useCalendarLocale();
  const [now, setNow] = useState(0);
  const [range, setRange] = useState<DateRange | undefined>(() =>
    checkIn && checkOut ? { from: parseISO(checkIn), to: parseISO(checkOut) } : undefined,
  );
  // The visible month stays anchored to the chosen check-in (or the
  // check-in handed in by the search) instead of drifting back to the
  // current month whenever the calendar remounts or props change.
  const [month, setMonth] = useState<Date | undefined>(() =>
    checkIn ? parseISO(checkIn) : undefined,
  );
  useEffect(() => {
    if (checkIn) setMonth(parseISO(checkIn));
  }, [checkIn]);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const category = data.categories.find((cat) => cat.id === categoryId && cat.active);
  if (!category) return <p className="mt-6 text-sm text-muted-foreground">{c("empty")}</p>;

  const from = range?.from ? format(range.from, "yyyy-MM-dd") : "";
  const to = range?.to ? format(range.to, "yyyy-MM-dd") : "";
  // A red (booked) night can never be part of a new stay; checkout on a red day is allowed (exclusive).
  const nightOpen = (date: string) =>
    calendarBookedRooms(data, categoryId, date) === 0 &&
    calendarAvailability(data, categoryId, date, now) >= rooms;
  const stayOpen = (a: string, b: string) => {
    if (!calendarStayAvailable(data, categoryId, a, b, rooms, now)) return false;
    for (let d = a; d < b; d = addCalendarDays(d, 1)) if (!nightOpen(d)) return false;
    return true;
  };
  const valid = !!from && !!to && stayOpen(from, to);
  const pending = !!range?.from && !range.to;
  const count = (day: Date) =>
    calendarAvailability(data, categoryId, format(day, "yyyy-MM-dd"), now);
  const disabled = (day: Date) => {
    const date = format(day, "yyyy-MM-dd");
    if (date < todayISO()) return true;
    if (pending && date > from) return !stayOpen(from, date);
    return !nightOpen(date);
  };
  const select = (day: Date | undefined) => {
    if (!day) return;
    const date = format(day, "yyyy-MM-dd");
    if (pending && date > from && stayOpen(from, date)) {
      setRange({ from: range?.from, to: day });
      onChange?.(from, date);
    } else if (nightOpen(date)) {
      setRange({ from: day, to: undefined });
      setMonth(day);
    }
  };

  return (
    <section aria-label={c("title")} className="min-w-0 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <CalendarDays className="size-5 text-copper" />
          {c("title")}
        </h2>
        {range?.from && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setRange(undefined);
              setMonth(checkIn ? parseISO(checkIn) : undefined);
            }}
          >
            <RotateCcw />
            {c("reset")}
          </Button>
        )}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {pick(category.name, lang)} · {c("category")}
      </p>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-primary" />
          {c("available")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-destructive" />
          {c("booked")} / {c("occupied")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-copper" />
          {c("selected")}
        </span>
      </div>
      <div className="availability-calendar @container mt-5 overflow-hidden border-y border-border bg-background/50 py-4">
        <Calendar
          mode="single"
          numberOfMonths={mobile ? 1 : 2}
          selected={pending ? range?.from : undefined}
          onSelect={select}
          {...(month ? { month, onMonthChange: setMonth } : { onMonthChange: setMonth })}
          locale={locale}
          dir={lang === "ar" ? "rtl" : "ltr"}
          showOutsideDays={false}
          disabled={disabled}
          className="pointer-events-auto mx-auto w-full max-w-[648px] [--cell-size:2.75rem]"
          classNames={{
            root: "w-full",
            months: "relative grid w-full grid-cols-1 gap-8 @min-[620px]:grid-cols-2",
            month: "mx-auto flex w-full max-w-[19.25rem] flex-col gap-4",
            disabled: "text-muted-foreground",
            today: "rounded-md ring-1 ring-inset ring-copper",
          }}
          modifiers={{
            occupied: (day) =>
              format(day, "yyyy-MM-dd") >= todayISO() &&
              (count(day) < rooms ||
                calendarBookedRooms(data, categoryId, format(day, "yyyy-MM-dd")) > 0),
            available: (day) =>
              format(day, "yyyy-MM-dd") >= todayISO() &&
              count(day) >= rooms &&
              calendarBookedRooms(data, categoryId, format(day, "yyyy-MM-dd")) === 0,
            stay: (day) =>
              !!from &&
              !!to &&
              format(day, "yyyy-MM-dd") >= from &&
              format(day, "yyyy-MM-dd") <= to,
          }}
          modifiersClassNames={{
            occupied:
              "[&_button]:!text-destructive [&_button]:!bg-destructive/15 [&_button]:disabled:opacity-100",
            available: "[&_button]:text-primary [&_button]:bg-primary/5",
            stay: "[&_button]:!bg-copper [&_button]:!text-copper-foreground",
          }}
          components={{
            DayButton: (props) => {
              const free = count(props.day.date);
              const booked = calendarBookedRooms(
                data,
                categoryId,
                format(props.day.date, "yyyy-MM-dd"),
              );
              const label = `${format(props.day.date, "PPP", { locale })} · ${booked > 0 ? `${c("booked")} (${booked}) · ` : ""}${free >= rooms ? `${c("remaining")} (${free})` : c("occupied")}`;
              return (
                <CalendarDayButton
                  {...props}
                  aria-label={label}
                  title={label}
                  data-booked={booked}
                  data-date={format(props.day.date, "yyyy-MM-dd")}
                  data-availability={free >= rooms ? "available" : "occupied"}
                />
              );
            },
          }}
        />
      </div>
      <div className="mt-4" aria-live="polite">
        <p className="text-sm font-medium">
          {!from ? c("arrival") : !to ? c("departure") : c("selected")}
        </p>
        {range?.from && (
          <p className="mt-1 text-sm text-muted-foreground">
            {format(range.from, "PPP", { locale })}
            {range.to ? ` → ${format(range.to, "PPP", { locale })}` : ""}
          </p>
        )}
        {from && to && !valid && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {c("invalid")}
          </p>
        )}
      </div>
      {!onChange && (
        <Button
          asChild={valid}
          disabled={!valid}
          variant="hospitality"
          className="mt-4 h-auto min-h-12 w-full whitespace-normal px-4 py-3 sm:w-auto sm:min-w-60"
        >
          {valid ? (
            <Link
              to="/book/room/$categoryId"
              params={{ categoryId }}
              search={{
                checkIn: from,
                checkOut: to,
                rooms,
                adults: adults ?? category.maxOccupancy,
                children,
              }}
            >
              {c("continue")}
              <ArrowRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          ) : (
            <span>{c("continue")}</span>
          )}
        </Button>
      )}
    </section>
  );
}

/** Editorial room types are separate from booking inventory: no synthetic rooms. */
export function RoomTypeAvailability({ capacity }: { capacity: number }) {
  const { data } = useBooking();
  const { lang } = useI18n();
  const c = useCalendarCopy();
  const categories = data.categories.filter((cat) => cat.active && cat.maxOccupancy === capacity);
  const [chosen, setChosen] = useState("");
  const categoryId = categories.find((cat) => cat.id === chosen)?.id ?? categories[0]?.id;
  if (!categoryId) return <p className="mt-6 text-sm text-muted-foreground">{c("empty")}</p>;
  return (
    <>
      {categories.length > 1 && (
        <select
          aria-label={c("title")}
          value={categoryId}
          onChange={(event) => setChosen(event.target.value)}
          className="mt-6 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        >
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {pick(cat.name, lang)}
            </option>
          ))}
        </select>
      )}
      <RoomAvailabilityCalendar key={categoryId} categoryId={categoryId} />
    </>
  );
}

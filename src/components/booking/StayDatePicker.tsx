import { useState } from "react";
import { format, parseISO } from "date-fns";
import { CalendarDays, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n";
import { useCalendarLocale } from "@/lib/booking/calendar-copy";
import { useBooking } from "@/lib/booking/db";
import { calendarAvailability } from "@/lib/booking/engine";

export function StayDatePicker({
  id,
  label,
  value,
  min,
  onChange,
  invalid,
  describedBy,
}: {
  id: string;
  label: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
  invalid?: boolean | undefined;
  describedBy?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const { lang } = useI18n();
  const locale = useCalendarLocale();
  const { data } = useBooking();
  const full = (day: Date) => {
    const date = format(day, "yyyy-MM-dd");
    return data.categories
      .filter((c) => c.active)
      .every((c) => calendarAvailability(data, c.id, date, Date.now()) < 1);
  };
  const selected = value ? parseISO(value) : undefined;
  const earliest = min ? parseISO(min) : undefined;
  const initialMonth = selected ?? earliest;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="mt-1 h-11 w-full min-w-0 justify-between gap-2 rounded-lg border-input bg-card px-3 text-start text-sm font-normal shadow-none hover:border-copper hover:bg-secondary focus-visible:ring-copper"
        >
          <span className="truncate">
            {selected ? format(selected, "dd MMM yyyy", { locale }) : label}
          </span>
          <CalendarDays className="size-4 shrink-0 text-copper" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        avoidCollisions
        collisionPadding={{
          top:
            (typeof document === "undefined"
              ? 96
              : Number.parseInt(
                  getComputedStyle(document.documentElement).getPropertyValue(
                    "--site-header-height",
                  ),
                  10,
                ) || 96) + 12,
          right: 12,
          bottom: 12,
          left: 12,
        }}
        aria-label={label}
        className="max-h-[var(--radix-popover-content-available-height)] w-[min(22.5rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border-border bg-card p-0 text-card-foreground shadow-lg"
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        <div className="flex items-center gap-2 border-b border-border bg-secondary/50 px-5 py-3">
          <CalendarDays className="size-4 text-copper" aria-hidden="true" />
          <span className="flex-1 text-sm font-medium">{label}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={lang === "ar" ? "إغلاق" : "Close"}
            onClick={() => setOpen(false)}
          >
            <X aria-hidden />
          </Button>
        </div>
        <Calendar
          key={value || min}
          mode="single"
          selected={selected}
          {...(initialMonth ? { defaultMonth: initialMonth } : {})}
          locale={locale}
          dir={lang === "ar" ? "rtl" : "ltr"}
          autoFocus
          disabled={(day) => (!!earliest && day < earliest) || full(day)}
          onSelect={(date) => {
            if (date) {
              onChange(format(date, "yyyy-MM-dd"));
              setOpen(false);
            }
          }}
          className="w-full bg-card p-4 [--cell-size:2.75rem]"
          classNames={{
            root: "w-full",
            month: "flex w-full flex-col gap-4",
            weekday:
              "flex-1 select-none whitespace-nowrap rounded-md px-0.5 text-center text-xs font-medium",
            caption_label: "text-base font-medium",
            today: "rounded-md bg-secondary text-copper ring-1 ring-inset ring-copper/40",
            disabled:
              "text-muted-foreground opacity-35 line-through decoration-destructive/70 decoration-2",
            outside: "text-muted-foreground opacity-50",
          }}
          formatters={{
            formatWeekdayName: (date) =>
              lang === "ar"
                ? (["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"][date.getDay()] ?? "")
                : date.toLocaleDateString(locale.code, { weekday: "short" }),
          }}
        />
        <p className="border-t border-border px-5 py-2.5 text-xs font-semibold text-muted-foreground">
          {lang === "ar"
            ? "الأيام المشطوبة كاملة أو مقفولة ومش متاحة للحجز"
            : "Crossed days are full or closed"}
        </p>
      </PopoverContent>
    </Popover>
  );
}

import { BadgeCheck, CalendarOff, TriangleAlert } from "lucide-react";
import { bookingVisibilityIssues, closedUntil } from "@/lib/booking/engine";
import { useBooking } from "@/lib/booking/db";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";

/** Tells the owner whether a room type appears on the public booking page, and what is missing if not. */
export function BookingVisibilityNote({ categoryId }: { categoryId: string }) {
  const { data } = useBooking();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const issues = bookingVisibilityIssues(data, categoryId);
  const label = {
    inactive: dc("hiddenInactive"),
    test_data: dc("hiddenTestData"),
    no_rate: dc("hiddenNoRate"),
    no_rooms: dc("hiddenNoRooms"),
  } as const;
  if (issues.length > 0) {
    return (
      <div className="w-full rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-destructive shadow-sm">
        <ul className="space-y-2 text-xs font-semibold leading-5">
          {issues.map((i) => (
            <li key={i} className="flex items-start gap-2">
              <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{label[i]}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const reopens = closedUntil(data, categoryId);
  if (reopens) {
    const date = formatDateTime(lang, `${reopens}T00:00:00Z`, {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return (
      <p className="flex w-full items-start gap-2 break-words rounded-2xl border border-copper/30 bg-copper/10 px-3.5 py-3 text-xs font-semibold leading-5 text-copper shadow-sm">
        <CalendarOff size={15} className="mt-0.5 shrink-0" aria-hidden />
        <span className="min-w-0">{dc("closedUntil").replace("{date}", date)}</span>
      </p>
    );
  }
  return (
    <p
      className="flex w-full items-start gap-2 break-words rounded-2xl border px-3.5 py-3 text-xs font-extrabold leading-5 shadow-sm"
      style={{ backgroundColor: "#dcfce7", borderColor: "#16a34a55", color: "#14532d" }}
    >
      <BadgeCheck size={15} className="mt-0.5 shrink-0" aria-hidden />
      <span className="min-w-0">{dc("shownOnBooking")}</span>
    </p>
  );
}

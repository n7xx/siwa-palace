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
    no_rate: dc("hiddenNoRate"),
    no_rooms: dc("hiddenNoRooms"),
  } as const;
  if (issues.length > 0) {
    return (
      <ul className="mt-1 space-y-0.5 text-xs text-destructive">
        {issues.map((i) => (
          <li key={i}>• {label[i]}</li>
        ))}
      </ul>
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
      <p className="mt-1 text-xs text-copper">• {dc("closedUntil").replace("{date}", date)}</p>
    );
  }
  return <p className="mt-1 text-xs text-primary">✓ {dc("shownOnBooking")}</p>;
}

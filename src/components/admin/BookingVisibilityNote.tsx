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
      <ul className="mt-2 max-w-72 space-y-1 text-xs leading-5 text-destructive">
        {issues.map((i) => (
          <li key={i} className="flex gap-1.5">
            <span aria-hidden>•</span>
            <span className="min-w-0 break-words">{label[i]}</span>
          </li>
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
      <p className="mt-2 max-w-72 break-words text-xs leading-5 text-copper">
        • {dc("closedUntil").replace("{date}", date)}
      </p>
    );
  }
  return (
    <p className="mt-2 max-w-72 break-words text-xs leading-5 text-primary">
      ✓ {dc("shownOnBooking")}
    </p>
  );
}

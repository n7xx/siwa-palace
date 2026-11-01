import { bookingVisibilityIssues } from "@/lib/booking/engine";
import { useBooking } from "@/lib/booking/db";
import { useDashboardCopy } from "@/lib/dashboard-copy";

/** Tells the owner whether a room type appears on the public booking page, and what is missing if not. */
export function BookingVisibilityNote({ categoryId }: { categoryId: string }) {
  const { data } = useBooking();
  const dc = useDashboardCopy();
  const issues = bookingVisibilityIssues(data, categoryId);
  if (issues.length === 0) return <p className="mt-1 text-xs text-primary">✓ {dc("shownOnBooking")}</p>;
  const label = { inactive: dc("hiddenInactive"), no_rate: dc("hiddenNoRate"), no_rooms: dc("hiddenNoRooms") } as const;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-destructive">
      {issues.map((i) => <li key={i}>• {label[i]}</li>)}
    </ul>
  );
}

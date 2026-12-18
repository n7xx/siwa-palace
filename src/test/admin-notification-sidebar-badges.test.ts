import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  markNotificationsReadForRoute,
  unreadNotificationCountsByRoute,
  type AdminNotification,
} from "@/lib/admin-notifications";

const item = (id: string, resource: string, read = false): AdminNotification => ({
  id,
  resource,
  action: "created",
  subjectId: null,
  at: "2026-12-18T14:00:00Z",
  category: "website",
  read,
});

describe("sidebar notification badges", () => {
  it("counts unread notifications by their source sidebar tab", () => {
    const counts = unreadNotificationCountsByRoute([
      item("1", "reservations"),
      item("2", "reservations"),
      item("3", "payments"),
      item("4", "tab_receipts"),
      item("5", "contact_messages"),
      item("6", "email_outbox"),
      item("7", "gallery_items"),
      item("8", "reservations", true),
    ]);
    expect(counts).toEqual({
      "/admin/reservations": 2,
      "/admin/payments": 2,
      "/admin/messages": 1,
      "/admin/emails": 1,
      "/admin/gallery": 1,
    });
  });

  it("clears only the visited tab and keeps other badges", () => {
    const items = [item("1", "reservations"), item("2", "contact_messages")];
    const next = markNotificationsReadForRoute(items, "/admin/messages");
    expect(next.map((row) => row.read)).toEqual([false, true]);
    expect(unreadNotificationCountsByRoute(next)).toEqual({ "/admin/reservations": 1 });
    expect(markNotificationsReadForRoute(next, "/admin/messages")).toBe(next);
  });

  it("wires realtime counts into desktop, collapsed and mobile sidebar tabs", () => {
    const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
    const bell = readFileSync("src/components/admin/AdminNotifications.tsx", "utf8");
    expect(admin).toContain("ADMIN_NOTIFICATION_COUNTS_EVENT");
    expect(admin).toContain(
      "<NavBadge count={notificationCounts[n.to] ?? 0} collapsed={collapsed} />",
    );
    expect(admin).toContain("<NavBadge count={notificationCounts[n.to] ?? 0} />");
    expect(bell).toContain("unreadNotificationCountsByRoute(items)");
    expect(bell).toContain("markNotificationsReadForRoute(rows, pathname)");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createNotificationToastGate,
  DEFAULT_NOTIFICATION_PREFERENCES,
  groupNotifications,
  hasVisibleActionToast,
  isDuplicateNotification,
  mergeNotifications,
  notificationCategory,
  notificationToastId,
  notificationTone,
  shouldNotify,
  unreadNotificationCount,
} from "@/lib/admin-notifications";
import { notificationCopy } from "@/lib/admin-notification-copy";
import { notificationPanelPosition } from "@/lib/admin-notification-panel";
import { tabLedgerCopy } from "@/lib/tab-ledger-copy";

const now = Date.parse("2026-12-18T10:00:00Z");
const event = (resource: string, id = "1", at = "2026-12-18T09:59:30Z") => ({
  id,
  resource,
  action: "created",
  subjectId: "x",
  at,
});

describe("admin notifications", () => {
  it("classifies bookings, money, messages and website events", () => {
    expect(notificationCategory("reservations")).toBe("bookings");
    expect(notificationCategory("payments")).toBe("money");
    expect(notificationCategory("tab_receipts")).toBe("money");
    expect(notificationCategory("contact_messages")).toBe("messages");
    expect(notificationCategory("gallery_items")).toBe("website");
    expect(notificationCategory("occupancy")).toBeNull();
    expect(notificationCategory("audit_events")).toBeNull();
  });
  it("dedupes and suppresses stale replay", () => {
    expect(
      shouldNotify(event("reservations"), DEFAULT_NOTIFICATION_PREFERENCES, new Set(), now)
        ?.category,
    ).toBe("bookings");
    expect(
      shouldNotify(event("reservations"), DEFAULT_NOTIFICATION_PREFERENCES, new Set(["1"]), now),
    ).toBeNull();
    expect(
      shouldNotify(
        event("payments", "2", "2026-12-18T09:00:00Z"),
        DEFAULT_NOTIFICATION_PREFERENCES,
        new Set(),
        now,
      ),
    ).toBeNull();
  });
  it("respects category preferences and merges by id", () => {
    const prefs = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
    prefs.categories.money = false;
    expect(shouldNotify(event("payments"), prefs, new Set(), now)).toBeNull();
    const item = shouldNotify(
      event("reservations"),
      DEFAULT_NOTIFICATION_PREFERENCES,
      new Set(),
      now,
    )!;
    expect(mergeNotifications([item], [item])).toHaveLength(1);
  });

  it("collapses duplicate bursts and groups stored generic history", () => {
    const first = shouldNotify(
      event("reservations", "10", "2026-12-18T09:59:00Z"),
      DEFAULT_NOTIFICATION_PREFERENCES,
      new Set(),
      now,
    )!;
    const duplicate = { ...first, id: "11", at: "2026-12-18T09:59:30Z" };
    const older = { ...first, id: "9", at: "2026-12-18T08:00:00Z", read: true };
    expect(isDuplicateNotification([first], duplicate)).toBe(true);
    const merged = mergeNotifications([first], [duplicate]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.count).toBe(2);
    expect(unreadNotificationCount(merged)).toBe(2);
    const groups = groupNotifications([older, first, duplicate]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.count).toBe(3);
    expect(groups[0]!.unreadCount).toBe(2);
    expect(groups[0]!.latest.id).toBe("11");
  });
  it("shows exactly one toast for one action fanning out to many events", () => {
    // One save writes reservations + payments + email_outbox + settings;
    // each table trigger emits its own SSE frame in the same burst.
    const gate = createNotificationToastGate();
    const burst = ["reservations", "payments", "email_outbox", "site_settings"].map(
      (resource, index) =>
        shouldNotify(
          { ...event(resource, String(20 + index)), subjectId: `subject-${index}` },
          DEFAULT_NOTIFICATION_PREFERENCES,
          new Set(),
          now,
        )!,
    );
    const shown = burst.filter((item) => gate.tryAcquire(item, now));
    expect(shown).toHaveLength(1);
    // A genuinely later, different action still toasts.
    const later = shouldNotify(
      { ...event("contact_messages", "30"), subjectId: "other" },
      DEFAULT_NOTIFICATION_PREFERENCES,
      new Set(),
      now,
    )!;
    expect(gate.tryAcquire(later, now + 5_000)).toBe(true);
  });
  it("collapses same-subject and same-key repeats arriving seconds apart", () => {
    const gate = createNotificationToastGate();
    const first = shouldNotify(
      event("reservations", "40"),
      DEFAULT_NOTIFICATION_PREFERENCES,
      new Set(),
      now,
    )!;
    expect(gate.tryAcquire(first, now)).toBe(true);
    // Same subject, different resource, after the burst window.
    const sameSubject = shouldNotify(
      event("payments", "41"),
      DEFAULT_NOTIFICATION_PREFERENCES,
      new Set(),
      now,
    )!;
    expect(gate.tryAcquire(sameSubject, now + 3_000)).toBe(false);
    // Same resource/action/subject repeat inside the duplicate window.
    const repeat = { ...first, id: "42" };
    expect(gate.tryAcquire(repeat, now + 30_000)).toBe(false);
    // Stable Sonner id: repeats replace instead of stacking.
    expect(notificationToastId(first)).toBe(notificationToastId(sameSubject));
  });
  it("stands the SSE toast down when the action toast is already visible", () => {
    const root = (found: boolean) =>
      ({ querySelector: () => (found ? ({} as Element) : null) }) as Pick<
        Document,
        "querySelector"
      >;
    expect(hasVisibleActionToast(root(true))).toBe(true);
    expect(hasVisibleActionToast(root(false))).toBe(false);
  });
  it("clamps the panel inside narrow and edge-anchored viewports", () => {
    // English/LTR shifts left from the bell; Arabic/RTL mirrors it and
    // shifts right. Both rectangles remain fully inside the viewport.
    expect(
      notificationPanelPosition({ left: 900, right: 940, bottom: 56 }, 1024, 768, "ltr"),
    ).toEqual({
      left: 524,
      top: 64,
      width: 416,
      maxHeight: 696,
    });
    expect(
      notificationPanelPosition({ left: 84, right: 124, bottom: 56 }, 1024, 768, "rtl"),
    ).toEqual({
      left: 84,
      top: 64,
      width: 416,
      maxHeight: 696,
    });
    const anchor = { left: 492, right: 532, bottom: 56 };
    expect(notificationPanelPosition(anchor, 1024, 768, "ltr").left).toBe(116);
    expect(notificationPanelPosition(anchor, 1024, 768, "rtl").left).toBe(492);
    expect(notificationPanelPosition({ left: 300, right: 340, bottom: 56 }, 360, 640)).toEqual({
      left: 8,
      top: 64,
      width: 344,
      maxHeight: 568,
    });
    const narrowRtl = notificationPanelPosition(
      { left: 20, right: 60, bottom: 56 },
      360,
      640,
      "rtl",
    );
    expect(narrowRtl.left).toBe(8);
    expect(narrowRtl.left + narrowRtl.width).toBeLessThanOrEqual(352);
    const short = notificationPanelPosition({ left: 20, right: 60, bottom: 500 }, 390, 560);
    expect(short.top + short.maxHeight).toBeLessThanOrEqual(552);
  });
  it("keeps the panel inside the viewport with clear responsive actions", () => {
    const bell = readFileSync("src/components/admin/AdminNotifications.tsx", "utf8");
    expect(bell).toContain("createPortal(panel, document.body)");
    expect(bell).toContain("notificationPanelPosition(anchor, window.innerWidth");
    expect(bell).toContain("left: panelPosition.left");
    expect(bell).toContain("width: panelPosition.width");
    expect(bell).not.toContain("sm:start-auto");
    expect(bell).not.toContain("sm:end-4");
    expect(bell).toContain("groupNotifications(items)");
    expect(bell).toContain('copy("markAllRead")');
    expect(bell).toContain('copy("clear")');
    expect(bell).toContain('copy("dismiss")');
    expect(bell).toContain("settingsOpen");
    expect(bell).toContain('timeZone: "Africa/Cairo"');
    expect(bell).not.toContain("absolute end-0 top-12");
    expect(bell).not.toContain("max-h-72");
  });
  it("uses distinct sound patterns and localized copy", () => {
    expect(notificationTone("money")).not.toEqual(notificationTone("bookings"));
    expect(notificationCopy("ar", "newBooking")).toContain("حجز");
    expect(notificationCopy("ar", "newMoney")).toContain("فلوس");
    expect(tabLedgerCopy("ar", "tabTab")).toBe("دفعات تاب");
  });
  it("wires bell, sound, SSE and Tab ledger tab", () => {
    const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
    const bell = readFileSync("src/components/admin/AdminNotifications.tsx", "utf8");
    const payments = readFileSync("src/routes/_authenticated/admin.payments.tsx", "utf8");
    expect(admin).toContain("<AdminNotifications />");
    expect(bell).toContain("/api/admin/events");
    expect(bell).toContain("AudioContext");
    expect(bell).toContain("last-event-id");
    expect(payments).toContain("<TabLedgerPanel />");
  });
});

describe("Tab receipts ledger", () => {
  it("keeps receipts separate, USD-only, auditable and live", () => {
    const migration = readFileSync("backend/migrations/0016_tab_receipts.sql", "utf8");
    const routes = readFileSync("backend/src/routes/admin.ts", "utf8");
    expect(migration).toContain("CREATE TABLE tab_receipts");
    expect(migration).toContain("currency = 'USD'");
    expect(migration).toContain("tab_receipt_allocations");
    expect(migration).toContain("emit_domain_event('admin', 'tab_receipts')");
    expect(routes).toContain('"/api/admin/tab-receipts"');
    expect(routes).toContain('"tab_receipt.recorded"');
    expect(routes).toContain('"tab_receipt.voided"');
    expect(routes).toContain("tab_allocation_exceeds_payment");
  });
});

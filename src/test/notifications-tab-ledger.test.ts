import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  mergeNotifications,
  notificationCategory,
  notificationTone,
  shouldNotify,
} from "@/lib/admin-notifications";
import { notificationCopy } from "@/lib/admin-notification-copy";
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
  it("uses distinct sound patterns and localized copy", () => {
    expect(notificationTone("money")).not.toEqual(notificationTone("bookings"));
    expect(notificationCopy("ar", "newBooking")).toContain("حجز");
    expect(notificationCopy("ar", "newMoney")).toContain("فلوس");
    expect(tabLedgerCopy("ar", "tabTab")).toContain("Tab");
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
    const migration = readFileSync("backend/migrations/0014_tab_receipts.sql", "utf8");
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

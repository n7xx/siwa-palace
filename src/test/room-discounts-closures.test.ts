import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  advertisedDiscount,
  availableRooms,
  categoryAvailability,
  closedUntil,
  closureCoversRoom,
  discountPercentForNight,
  quote,
  todayISO,
  addCalendarDays,
} from "@/lib/booking/engine";
import type { BookingData, InventoryBlock, RatePlan, RoomCategory } from "@/lib/booking/types";
import { emptyBookingData } from "@/lib/booking/seed";
import { applySiteChanges, connectedSiteData } from "@/lib/dashboard-data";
import { seedData } from "@/lib/store";
import { saveErrorInfo } from "@/lib/save-errors";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { dashboardCopyFor } from "@/lib/dashboard-copy";

const L = (en: string) => ({ en, ar: en, fr: en, de: en, it: en, es: en, ru: en });
const today = todayISO();
const checkIn = addCalendarDays(today, 10);
const checkOut = addCalendarDays(today, 13);

function category(overrides: Partial<RoomCategory> = {}): RoomCategory {
  return {
    id: "cat-double",
    name: L("Double"),
    description: L(""),
    maxOccupancy: 2,
    beds: "2 single beds",
    amenities: [],
    photos: [],
    active: true,
    ...overrides,
  };
}
const plan: RatePlan = {
  id: "plan-1",
  categoryId: "cat-double",
  name: L("Flex"),
  nightlyRateMinor: 10000,
  cancellation: "flexible",
  payment: "pay_at_property",
  depositPercent: 0,
  active: true,
};

function dataWith(blocks: InventoryBlock[]): BookingData {
  const base = emptyBookingData();
  return {
    ...base,
    categories: [category(), category({ id: "cat-triple", name: L("Triple"), maxOccupancy: 3 })],
    rooms: [
      { id: "room-1", categoryId: "cat-double", label: "101", active: true },
      { id: "room-2", categoryId: "cat-double", label: "102", active: true },
      { id: "room-3", categoryId: "cat-triple", label: "201", active: true },
    ],
    ratePlans: [plan],
    blocks,
  };
}
const block = (overrides: Partial<InventoryBlock>): InventoryBlock => ({
  id: "block-1",
  scope: "room",
  roomId: "room-1",
  categoryId: null,
  start: checkIn,
  end: checkOut,
  reason: "closed",
  ...overrides,
});

describe("category discount window", () => {
  const discounted = category({
    discountPercent: 25,
    discountStartDate: addCalendarDays(checkIn, 1),
    discountEndDate: addCalendarDays(checkIn, 1),
  });

  it("applies only to nights inside the exact inclusive window", () => {
    expect(discountPercentForNight(discounted, checkIn)).toBe(0);
    expect(discountPercentForNight(discounted, addCalendarDays(checkIn, 1))).toBe(25);
    expect(discountPercentForNight(discounted, addCalendarDays(checkIn, 2))).toBe(0);
    const result = quote({
      category: discounted,
      ratePlan: plan,
      checkIn,
      checkOut,
      rooms: 2,
      adults: 2,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.price.nightly.map((n) => n.rateMinor)).toEqual([10000, 7500, 10000]);
    expect(result.price.nightly[1]?.originalRateMinor).toBe(10000);
    expect(result.price.originalSubtotalMinor).toBe(60000);
    expect(result.price.discountMinor).toBe(5000);
    expect(result.price.subtotalMinor).toBe(55000);
    expect(result.price.totalMinor).toBe(55000);
  });

  it("advertises only a discount that has not ended", () => {
    expect(advertisedDiscount(discounted, today)?.percent).toBe(25);
    expect(
      advertisedDiscount(
        { ...discounted, discountStartDate: "2020-01-01", discountEndDate: "2020-01-02" },
        today,
      ),
    ).toBeNull();
    expect(advertisedDiscount(category(), today)).toBeNull();
  });

  it("rejects a percent without exact dates", () => {
    const result = quote({
      category: category({ discountPercent: 10 }),
      ratePlan: plan,
      checkIn,
      checkOut,
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    });
    expect(result).toEqual({ ok: false, error: "invalid_rate" });
  });
});

describe("scoped manual closures", () => {
  it("room closure closes only that room", () => {
    const data = dataWith([block({})]);
    expect(categoryAvailability(data, "cat-double", checkIn, checkOut)).toBe(1);
    expect(availableRooms(data, "cat-double", checkIn, checkOut)).toEqual(["room-2"]);
    expect(categoryAvailability(data, "cat-triple", checkIn, checkOut)).toBe(1);
  });

  it("category closure closes every room of the category only", () => {
    const data = dataWith([block({ scope: "category", roomId: null, categoryId: "cat-double" })]);
    expect(categoryAvailability(data, "cat-double", checkIn, checkOut)).toBe(0);
    expect(availableRooms(data, "cat-double", checkIn, checkOut)).toEqual([]);
    expect(categoryAvailability(data, "cat-triple", checkIn, checkOut)).toBe(1);
    // Reopening date is bookable again.
    expect(categoryAvailability(data, "cat-double", checkOut, addCalendarDays(checkOut, 1))).toBe(
      2,
    );
  });

  it("all-rooms closure closes every category and reports reopening", () => {
    const data = dataWith([
      block({ scope: "all", roomId: null, categoryId: null, start: today, end: checkIn }),
    ]);
    expect(categoryAvailability(data, "cat-double", today, addCalendarDays(today, 1))).toBe(0);
    expect(categoryAvailability(data, "cat-triple", today, addCalendarDays(today, 1))).toBe(0);
    expect(closedUntil(data, "cat-double", today)).toBe(checkIn);
    expect(closureCoversRoom(data.blocks[0]!, data.rooms[2]!)).toBe(true);
  });
});

describe("category deletion through the website rooms bridge", () => {
  it("removes the category and its rate plans instead of deactivating", () => {
    const booking = dataWith([]);
    const site = connectedSiteData(seedData(), booking);
    const next = { ...site, rooms: site.rooms.filter((r) => r.id !== "cat-double") };
    const updated = applySiteChanges(booking, site, next);
    expect(updated.categories.map((c) => c.id)).toEqual(["cat-triple"]);
    expect(updated.ratePlans).toEqual([]);
    // Physical rooms stay: the server/UI forbid deleting a category with rooms.
    expect(updated.rooms).toHaveLength(3);
  });
});

describe("clear delete and closure errors", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("names the exact reason in English and Arabic", () => {
    expect(saveErrorInfo({ code: "category_has_rooms", status: 409 }, "en").message).toContain(
      "physical rooms",
    );
    expect(saveErrorInfo({ code: "category_has_rooms", status: 409 }, "ar").message).toContain(
      "غرف فعلية",
    );
    expect(
      saveErrorInfo({ code: "room_has_active_bookings", status: 409 }, "en").message,
    ).toContain("active booking");
  });
});

describe("migration 0027 guards", () => {
  const sql = readFileSync("backend/migrations/0027_room_discounts_closures.sql", "utf8");
  it("renames only unambiguous seeded/demo labels and creates nothing", () => {
    expect(sql).toContain("HAVING count(*) = 1");
    expect(sql).toContain("'Single'");
    expect(sql).toContain("'Double'");
    expect(sql).toContain("'Triple'");
    expect(sql).not.toMatch(/INSERT INTO room_categories/i);
    expect(sql).not.toMatch(/DELETE FROM room_categories/i);
  });
  it("keeps discount and closure shapes constrained", () => {
    expect(sql).toContain("room_categories_discount_window");
    expect(sql).toContain("inventory_blocks_scope_shape");
    expect(sql).toContain("scope = 'all'");
  });
});

describe("room closures are easy to find", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });

  it("has a dedicated dashboard navigation entry to the closures section", () => {
    const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
    expect(admin).toContain('to: "/admin/closures"');
    expect(admin).toContain('key: "dash.roomClosures"');
    expect(admin).toContain("icon: CalendarOff");
    expect(admin).toContain("includeHash: true");
  });

  it("puts the closures section before room types with a clear action and hint", () => {
    const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
    expect(inventory.indexOf('id="room-closures"')).toBeGreaterThan(-1);
    expect(inventory.indexOf('id="room-closures"')).toBeLessThan(
      inventory.indexOf('title={bc("adm.inv.categories")}'),
    );
    expect(inventory).toContain('title={dc("roomClosures")}');
    expect(inventory).toContain('dc("closeRooms")');
    expect(inventory).toContain('dc("roomClosuresHint")');
    expect(inventory).not.toContain('bc("adm.inv.blocks")');
    expect(inventory).not.toContain('bc("adm.inv.addBlock")');
  });

  it("names the feature plainly in Arabic and English", () => {
    expect(dashboardCopyFor("ar", "roomClosures")).toBe("غلق الغرف");
    expect(dashboardCopyFor("ar", "closeRooms")).toBe("اقفل غرف");
    expect(dashboardCopyFor("en", "roomClosures")).toBe("Room closures");
    expect(dashboardCopyFor("en", "closeRooms")).toBe("Close rooms");
  });
});

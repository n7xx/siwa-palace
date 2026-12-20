import { describe, expect, it } from "vitest";
import {
  canTransition,
  categoryAvailability,
  checkoutAfterCheckInChange,
  makeReference,
  nightsBetween,
  pruneHolds,
  quote,
  rangesOverlap,
  roomNightlyRateFor,
} from "@/lib/booking/engine";
import { emptyBookingData } from "@/lib/booking/seed";
import { seedBookingData } from "./fixtures/booking-fixture";
import type { Reservation } from "@/lib/booking/types";

const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

function seedQuote(categoryId = "cat-sample-double", planIndex = 0) {
  const d = seedBookingData();
  const category = d.categories.find((c) => c.id === categoryId)!;
  const ratePlan = d.ratePlans.filter((p) => p.categoryId === category.id)[planIndex]!;
  return { d, category, ratePlan };
}

describe("date math", () => {
  it("computes nights with check-out exclusive", () => {
    expect(nightsBetween("2026-03-01", "2026-03-05")).toBe(4);
  });
  it("rolls check-out to check-in + 1 when check-in moves past it", () => {
    expect(checkoutAfterCheckInChange("2026-12-20", "2026-12-18")).toBe("2026-12-21");
    expect(checkoutAfterCheckInChange("2026-12-20", "2026-12-20")).toBe("2026-12-21");
    expect(checkoutAfterCheckInChange("2026-12-31", "2026-12-30")).toBe("2027-01-01");
    expect(checkoutAfterCheckInChange("2026-12-20", "")).toBe("2026-12-21");
  });
  it("keeps a still-valid check-out untouched", () => {
    expect(checkoutAfterCheckInChange("2026-12-17", "2026-12-22")).toBe("2026-12-22");
    expect(checkoutAfterCheckInChange("", "2026-12-22")).toBe("2026-12-22");
  });
  it("back-to-back stays do not overlap", () => {
    expect(rangesOverlap("2026-03-01", "2026-03-05", "2026-03-05", "2026-03-08")).toBe(false);
    expect(rangesOverlap("2026-03-01", "2026-03-05", "2026-03-04", "2026-03-08")).toBe(true);
  });
});

describe("pricing engine", () => {
  it("calculates subtotal, tax, deposit and balance in minor units", () => {
    const { d, category, ratePlan } = seedQuote("cat-sample-double", 0); // 1800.00 EGP/night flexible
    const q = quote({
      category,
      ratePlan,
      checkIn: future(10),
      checkOut: future(13),
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: d.settings.taxPercent,
      serviceFeeMinor: 0,
    });
    if (!q.ok) throw new Error(q.error);
    expect(q.price.nightly).toHaveLength(3);
    expect(q.price.subtotalMinor).toBe(3 * 180000);
    expect(q.price.taxMinor).toBe(Math.round(3 * 180000 * 0.14));
    expect(q.price.totalMinor).toBe(q.price.subtotalMinor + q.price.taxMinor);
    expect(q.price.depositMinor).toBe(0);
    expect(q.price.balanceMinor).toBe(q.price.totalMinor);
  });

  it("rejects invalid dates, past dates and over-occupancy", () => {
    const { d, category, ratePlan } = seedQuote();
    const base = {
      category,
      ratePlan,
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: d.settings.taxPercent,
      serviceFeeMinor: 0,
    };
    expect(quote({ ...base, checkIn: future(5), checkOut: future(5) }).ok).toBe(false);
    expect(quote({ ...base, checkIn: "2020-01-01", checkOut: "2020-01-03" }).ok).toBe(false);
    expect(quote({ ...base, checkIn: future(5), checkOut: future(7), adults: 5 }).ok).toBe(false);
  });

  it("full prepay plan makes deposit equal total", () => {
    const { d, category, ratePlan } = seedQuote("cat-sample-double", 1); // non-refundable prepay
    const q = quote({
      category,
      ratePlan,
      checkIn: future(10),
      checkOut: future(12),
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: d.settings.taxPercent,
      serviceFeeMinor: 0,
    });
    if (!q.ok) throw new Error(q.error);
    expect(q.price.depositMinor).toBe(q.price.totalMinor);
  });
});

describe("availability", () => {
  it("counts physical rooms minus overlapping reservations and holds", () => {
    const d = seedBookingData();
    const cat = d.categories.find((c) => c.id === "cat-sample-double")!; // 3 rooms
    expect(categoryAvailability(d, cat.id, future(10), future(13))).toBe(3);
    const res: Reservation = {
      id: "r1",
      reference: "SP-AAAA11",
      categoryId: cat.id,
      roomId: null,
      ratePlanId: "rate-sample-flex",
      checkIn: future(10),
      checkOut: future(13),
      nights: 3,
      rooms: 1,
      adults: 2,
      children: 0,
      guest: { name: "T", email: "t@t.co", phone: "", country: "", arrivalTime: "", requests: "" },
      status: "confirmed",
      price: {
        currency: "USD",
        nightly: [],
        subtotalMinor: 0,
        taxPercent: 0,
        taxMinor: 0,
        feesMinor: 0,
        totalMinor: 0,
        depositMinor: 0,
        balanceMinor: 0,
      },
      ratePlanSnapshot: { name: cat.name, cancellation: "flexible", payment: "pay_at_property" },
      createdAt: "",
      updatedAt: "",
      notes: "",
    };
    const withRes = { ...d, reservations: [res] };
    expect(categoryAvailability(withRes, cat.id, future(10), future(13))).toBe(2);
    // cancelled reservation frees the room
    const cancelled = { ...withRes, reservations: [{ ...res, status: "cancelled" as const }] };
    expect(categoryAvailability(cancelled, cat.id, future(10), future(13))).toBe(3);
    // active hold blocks, expired hold does not
    const held = {
      ...d,
      holds: [
        {
          id: "h1",
          categoryId: cat.id,
          checkIn: future(10),
          checkOut: future(13),
          rooms: 1,
          expiresAt: Date.now() + 60000,
          reservationId: null,
        },
      ],
    };
    expect(categoryAvailability(held, cat.id, future(10), future(13))).toBe(2);
    const expired = {
      ...d,
      holds: [
        {
          id: "h1",
          categoryId: cat.id,
          checkIn: future(10),
          checkOut: future(13),
          rooms: 1,
          expiresAt: Date.now() - 1000,
          reservationId: null,
        },
      ],
    };
    expect(categoryAvailability(expired, cat.id, future(10), future(13))).toBe(3);
  });

  it("pruneHolds drops expired unlinked holds", () => {
    const d = emptyBookingData();
    const withHolds = {
      ...d,
      holds: [
        {
          id: "a",
          categoryId: "c",
          checkIn: "2026-01-01",
          checkOut: "2026-01-02",
          rooms: 1,
          expiresAt: Date.now() - 1,
          reservationId: null,
        },
        {
          id: "b",
          categoryId: "c",
          checkIn: "2026-01-01",
          checkOut: "2026-01-02",
          rooms: 1,
          expiresAt: Date.now() + 60000,
          reservationId: null,
        },
      ],
    };
    expect(pruneHolds(withHolds).holds.map((h) => h.id)).toEqual(["b"]);
  });
});

describe("reservation state machine", () => {
  it("allows valid transitions and rejects invalid ones", () => {
    expect(canTransition("pending", "awaiting_payment")).toBe(true);
    expect(canTransition("awaiting_payment", "confirmed")).toBe(true);
    expect(canTransition("confirmed", "refund_pending")).toBe(true);
    expect(canTransition("refund_pending", "refunded")).toBe(true);
    expect(canTransition("cancelled", "confirmed")).toBe(false);
    expect(canTransition("refunded", "pending")).toBe(false);
    expect(canTransition("pending", "refunded")).toBe(false);
  });
});

describe("references", () => {
  it("generates unique unpredictable references", () => {
    const refs = Array.from({ length: 50 }, () => makeReference([]));
    expect(new Set(refs).size).toBe(50);
    expect(refs[0]).toMatch(/^SP-[A-Z2-9]{6}$/);
  });
});

describe("seasonal price precedence", () => {
  it("season nightly price wins over base occupancy table", () => {
    const { ratePlan } = seedQuote();
    const plan = {
      ...ratePlan,
      occupancyRates: { "1": 1500, "2": 4000, "3": 6000 },
      seasonalRates: [
        { start: "2026-12-24", end: "2027-01-03", nightlyRateMinor: 9000 },
      ],
    };
    expect(roomNightlyRateFor(plan, "2026-12-25", 2)).toBe(9000);
    expect(roomNightlyRateFor(plan, "2026-12-10", 2)).toBe(4000);
  });
});

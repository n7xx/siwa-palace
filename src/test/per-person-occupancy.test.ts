import { describe, expect, it } from "vitest";
import { guestsPerRoomDistribution, minOccupancyFor, quote } from "@/lib/booking/engine";
import type { RatePlan, RoomCategory } from "@/lib/booking/types";
import { addCalendarDays, todayISO } from "@/lib/booking/engine";

const L = (en: string) => ({ en, ar: en, fr: en, de: en, it: en, es: en, ru: en });
const category = (name: string, maxOccupancy: number): RoomCategory => ({
  id: name.toLowerCase(),
  name: L(name),
  description: L(""),
  maxOccupancy,
  minOccupancy: name === "Triple" ? 2 : 1,
  beds: "",
  amenities: [],
  photos: [],
  active: true,
});
const plan = (categoryId: string, overrides: Partial<RatePlan> = {}): RatePlan => ({
  id: "plan",
  categoryId,
  name: L("Flex"),
  nightlyRateMinor: 9000,
  pricingMode: "per_person",
  perPersonRateMinor: 4000,
  occupancyRates: {},
  cancellation: "flexible",
  payment: "pay_at_property",
  depositPercent: 0,
  active: true,
  ...overrides,
});
const quoteFor = (
  cat: RoomCategory,
  adults: number,
  rooms = 1,
  overrides: Partial<RatePlan> = {},
) =>
  quote({
    category: cat,
    ratePlan: plan(cat.id, overrides),
    checkIn: addCalendarDays(todayISO(), 30),
    checkOut: addCalendarDays(todayISO(), 32),
    rooms,
    adults,
    children: 0,
    taxPercent: 0,
    serviceFeeMinor: 0,
  });

describe("per-person occupancy pricing", () => {
  it("enforces Single 1, Double 1-2 and Triple 2-3", () => {
    expect(minOccupancyFor(category("Triple", 3))).toBe(2);
    expect(quoteFor(category("Single", 1), 1).ok).toBe(true);
    expect(quoteFor(category("Single", 1), 2).ok).toBe(false);
    expect(quoteFor(category("Double", 2), 1).ok).toBe(true);
    expect(quoteFor(category("Double", 2), 2).ok).toBe(true);
    expect(quoteFor(category("Triple", 3), 1).ok).toBe(false);
    expect(quoteFor(category("Triple", 3), 2).ok).toBe(true);
    expect(quoteFor(category("Triple", 3), 3).ok).toBe(true);
    expect(guestsPerRoomDistribution(3, 2, 2, 3)).toBeNull();
    expect(guestsPerRoomDistribution(5, 2, 2, 3)).toEqual([3, 2]);
  });

  it("multiplies editable per-person price by guests", () => {
    const result = quoteFor(category("Triple", 3), 3);
    expect(result.ok && result.price.subtotalMinor).toBe(2 * 3 * 4000);
    expect(result.ok && result.price.perPersonRateMinor).toBe(4000);
  });

  it("explicit occupancy prices win over per-person price", () => {
    const result = quoteFor(category("Triple", 3), 5, 2, {
      occupancyRates: { "2": 7000, "3": 10000 },
    });
    expect(result.ok && result.price.subtotalMinor).toBe(2 * 17000);
    expect(result.ok && result.price.guestsPerRoom).toEqual([3, 2]);
  });
});

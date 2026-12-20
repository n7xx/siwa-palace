import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  guestsPerRoom,
  occupancyRange,
  quote,
  todayISO,
} from "@/lib/booking/engine";
import type { RatePlan, RoomCategory } from "@/lib/booking/types";

const checkIn = addCalendarDays(todayISO(), 30);
const checkOut = addCalendarDays(checkIn, 2);

const category = (maxOccupancy: number): RoomCategory => ({
  id: `cat-${maxOccupancy}`,
  name: {
    en: maxOccupancy === 1 ? "Single" : maxOccupancy === 2 ? "Double" : "Triple",
    ar: "",
    fr: "",
    de: "",
    it: "",
    es: "",
    ru: "",
  },
  description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  maxOccupancy,
  beds: "",
  amenities: [],
  photos: [],
  depositPercent: 25,
  active: true,
});

const plan = (maxOccupancy: number, overrides: Partial<RatePlan> = {}): RatePlan => ({
  id: "plan-1",
  categoryId: `cat-${maxOccupancy}`,
  name: { en: "Flex", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  nightlyRateMinor: 100000,
  cancellation: "flexible",
  payment: "deposit",
  depositPercent: 25,
  active: true,
  minNights: 1,
  maxNights: 60,
  seasonalRates: [],
  ...overrides,
});

const attempt = (
  maxOccupancy: number,
  guests: number,
  overrides: Partial<RatePlan> = {},
  rooms = 1,
  children = 0,
) =>
  quote({
    category: category(maxOccupancy),
    ratePlan: plan(maxOccupancy, overrides),
    checkIn,
    checkOut,
    rooms,
    adults: guests - children,
    children,
    taxPercent: 14,
    serviceFeeMinor: 1000,
  });

describe("occupancy matrix (0045)", () => {
  it("Single takes 1 only, Double 1-2, Triple 2-3 never 1", () => {
    expect(occupancyRange(1)).toEqual({ min: 1, max: 1 });
    expect(occupancyRange(2)).toEqual({ min: 1, max: 2 });
    expect(occupancyRange(3)).toEqual({ min: 2, max: 3 });
    const matrix: Array<[number, number, boolean]> = [
      [1, 1, true],
      [1, 2, false],
      [2, 1, true],
      [2, 2, true],
      [2, 3, false],
      [3, 1, false],
      [3, 2, true],
      [3, 3, true],
      [3, 4, false],
    ];
    for (const [maxOccupancy, guests, ok] of matrix) {
      const result = attempt(maxOccupancy, guests);
      expect(result.ok, `${maxOccupancy} guests=${guests}`).toBe(ok);
      if (!result.ok) expect(result.error).toBe("occupancy");
    }
    // Children count as guests.
    expect(attempt(3, 2, {}, 1, 1).ok).toBe(true);
    expect(attempt(1, 2, {}, 1, 1).ok).toBe(false);
  });

  it("multi-room parties must fill every room inside the range", () => {
    expect(guestsPerRoom(3, 2, 5)).toEqual([3, 2]);
    expect(guestsPerRoom(2, 2, 3)).toEqual([2, 1]);
    expect(guestsPerRoom(3, 2, 3)).toBeNull();
    expect(guestsPerRoom(2, 2, 1)).toBeNull();
    expect(attempt(3, 3, {}, 2).ok).toBe(false);
    expect(attempt(3, 4, {}, 2).ok).toBe(true);
  });
});

describe("occupancy pricing precedence (0045)", () => {
  it("occupancy price wins, then per-person, then existing nightly", () => {
    const priced = {
      occupancy1RateMinor: 60000,
      occupancy2RateMinor: 90000,
      perPersonPricingEnabled: true,
      perPersonRateMinor: 40000,
    };
    const two = attempt(2, 2, priced);
    if (!two.ok) throw new Error(two.error);
    expect(two.price.nightly[0]?.rateMinor).toBe(90000);
    expect(two.price.occupancyPricing?.source).toBe("occupancy");
    expect(two.price.subtotalMinor).toBe(2 * 90000);

    const perPerson = attempt(2, 2, {
      perPersonPricingEnabled: true,
      perPersonRateMinor: 40000,
    });
    if (!perPerson.ok) throw new Error(perPerson.error);
    expect(perPerson.price.nightly[0]?.rateMinor).toBe(80000);
    expect(perPerson.price.occupancyPricing?.source).toBe("per_person");

    const modeOff = attempt(2, 2, {
      perPersonPricingEnabled: false,
      perPersonRateMinor: 40000,
    });
    if (!modeOff.ok) throw new Error(modeOff.error);
    expect(modeOff.price.nightly[0]?.rateMinor).toBe(100000);
    expect(modeOff.price.occupancyPricing?.source).toBe("nightly");

    // Nothing set: existing rates untouched.
    const legacy = attempt(2, 1);
    if (!legacy.ok) throw new Error(legacy.error);
    expect(legacy.price.subtotalMinor).toBe(2 * 100000);
  });

  it("seasonal fallback, uneven rooms, deposit and tax stay consistent", () => {
    const seasonal = attempt(2, 1, {
      seasonalRates: [
        { start: addCalendarDays(checkIn, 1), end: checkOut, nightlyRateMinor: 150000 },
      ],
    });
    if (!seasonal.ok) throw new Error(seasonal.error);
    expect(seasonal.price.nightly.map((n) => n.rateMinor)).toEqual([100000, 150000]);

    const uneven = attempt(2, 3, { occupancy1RateMinor: 60000, occupancy2RateMinor: 90000 }, 2);
    if (!uneven.ok) throw new Error(uneven.error);
    expect(uneven.price.occupancyPricing?.guestsPerRoom).toEqual([2, 1]);
    expect(uneven.price.nightly[0]?.totalRateMinor).toBe(150000);
    expect(uneven.price.subtotalMinor).toBe(2 * 150000);
    expect(uneven.price.taxMinor).toBe(Math.round(uneven.price.subtotalMinor * 0.14));
    expect(uneven.price.feesMinor).toBe(2000);
    expect(uneven.price.totalMinor).toBe(
      uneven.price.subtotalMinor + uneven.price.taxMinor + uneven.price.feesMinor,
    );
    expect(uneven.price.depositMinor).toBe(Math.round(uneven.price.totalMinor * 0.25));
    expect(uneven.price.balanceMinor).toBe(uneven.price.totalMinor - uneven.price.depositMinor);
  });
});

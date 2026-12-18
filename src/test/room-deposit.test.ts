import { describe, expect, it } from "vitest";
import { effectiveDepositPercent, isDepositReservation, quote } from "@/lib/booking/engine";
import { seedBookingData } from "./fixtures/booking-fixture";

const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe("room-level deposit percentage", () => {
  it("overrides the legacy rate-plan percentage in checkout pricing", () => {
    const data = seedBookingData();
    const category = {
      ...data.categories.find((c) => c.id === "cat-sample-triple")!,
      depositPercent: 40,
    };
    const ratePlan = data.ratePlans.find(
      (p) => p.categoryId === category.id && p.payment === "deposit",
    )!;
    expect(ratePlan.depositPercent).toBe(30);
    expect(effectiveDepositPercent(category, ratePlan)).toBe(40);
    const result = quote({
      category,
      ratePlan,
      checkIn: future(10),
      checkOut: future(12),
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    });
    if (!result.ok) throw new Error(result.error);
    expect(result.price.depositMinor).toBe(Math.round(result.price.totalMinor * 0.4));
    expect(result.price.balanceMinor).toBe(result.price.totalMinor - result.price.depositMinor);
  });

  it("falls back to the rate-plan percentage when the room has none", () => {
    const data = seedBookingData();
    const category = data.categories.find((c) => c.id === "cat-sample-triple")!;
    const ratePlan = data.ratePlans.find(
      (p) => p.categoryId === category.id && p.payment === "deposit",
    )!;
    expect(effectiveDepositPercent({ ...category, depositPercent: 0 }, ratePlan)).toBe(30);
  });

  it("identifies only partial-deposit reservations for the deposits tab", () => {
    const base = {
      price: {
        currency: "USD" as const,
        nightly: [],
        subtotalMinor: 10000,
        taxPercent: 0,
        taxMinor: 0,
        feesMinor: 0,
        totalMinor: 10000,
        depositMinor: 4000,
        balanceMinor: 6000,
      },
      ratePlanSnapshot: {
        name: {} as never,
        cancellation: "flexible" as const,
        payment: "deposit" as const,
        depositPercent: 40,
      },
    };
    expect(isDepositReservation(base)).toBe(true);
    expect(
      isDepositReservation({
        ...base,
        ratePlanSnapshot: { ...base.ratePlanSnapshot, payment: "full_prepay" },
      }),
    ).toBe(false);
  });
});

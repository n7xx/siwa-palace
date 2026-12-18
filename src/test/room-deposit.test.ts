import { describe, expect, it } from "vitest";
import {
  effectiveDepositPercent,
  isDepositAwaitingReservation,
  isDepositBalanceReservation,
  isDepositPaidReservation,
  isPaidInFullReservation,
  isDepositReservation,
  quote,
} from "@/lib/booking/engine";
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

  it("puts only guests who actually covered the deposit in the deposit-paid tab", () => {
    const base = {
      status: "confirmed" as const,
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
    // Chose deposit but paid nothing, or only part of it: not in the tab.
    expect(isDepositPaidReservation(base, 0)).toBe(false);
    expect(isDepositPaidReservation(base, 3999)).toBe(false);
    // Covered the deposit exactly, or paid more towards the balance: in.
    expect(isDepositPaidReservation(base, 4000)).toBe(true);
    expect(isDepositPaidReservation(base, 7500)).toBe(true);
    // A completed refund that drops net receipts below the deposit removes them.
    expect(isDepositPaidReservation(base, 4000 - 1)).toBe(false);
    // Full prepayment is not the deposit tab, and dead bookings drop out.
    expect(
      isDepositPaidReservation(
        { ...base, ratePlanSnapshot: { ...base.ratePlanSnapshot, payment: "full_prepay" } },
        10000,
      ),
    ).toBe(false);
    expect(isDepositPaidReservation({ ...base, status: "cancelled" }, 4000)).toBe(false);
    expect(isDepositPaidReservation({ ...base, status: "expired" }, 4000)).toBe(false);
    expect(isDepositPaidReservation({ ...base, status: "awaiting_payment" }, 4000)).toBe(true);
    // Deposits workspace keeps only guests who still owe the balance.
    expect(isDepositBalanceReservation(base, 4000)).toBe(true);
    expect(isDepositBalanceReservation(base, 7500)).toBe(true);
    expect(isDepositBalanceReservation(base, 10000)).toBe(false);
    expect(isPaidInFullReservation(base, 9999)).toBe(false);
    expect(isPaidInFullReservation(base, 10000)).toBe(true);
  });
  it("puts guests who have not covered the deposit in the awaiting-deposit tab", () => {
    const base = {
      status: "awaiting_payment" as const,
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
    // Paid nothing or only part of the deposit: still awaiting.
    expect(isDepositAwaitingReservation(base, 0)).toBe(true);
    expect(isDepositAwaitingReservation(base, 3999)).toBe(true);
    expect(isDepositAwaitingReservation({ ...base, status: "pending" }, 0)).toBe(true);
    expect(isDepositAwaitingReservation({ ...base, status: "payment_failed" }, 1000)).toBe(true);
    // Covered the deposit: moves to deposit-paid, never both tabs.
    expect(isDepositAwaitingReservation(base, 4000)).toBe(false);
    expect(isDepositAwaitingReservation(base, 10000)).toBe(false);
    // Dead bookings and full prepayment are not awaiting a deposit.
    expect(isDepositAwaitingReservation({ ...base, status: "cancelled" }, 0)).toBe(false);
    expect(isDepositAwaitingReservation({ ...base, status: "expired" }, 0)).toBe(false);
    expect(
      isDepositAwaitingReservation(
        { ...base, ratePlanSnapshot: { ...base.ratePlanSnapshot, payment: "full_prepay" } },
        0,
      ),
    ).toBe(false);
  });
});

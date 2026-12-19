import { describe, expect, it } from "vitest";
import type { RatePlan } from "@/lib/booking/types";
import { ratePlanWithUndoneState, resolveRatePlanForUndo } from "@/lib/rate-plan-undo";

const plan = (overrides: Partial<RatePlan> = {}): RatePlan => ({
  id: "server-plan",
  categoryId: "double",
  name: { en: "Disposable", ar: "تجريبية" } as RatePlan["name"],
  nightlyRateMinor: 12000,
  cancellation: "flexible",
  payment: "pay_at_property",
  depositPercent: 0,
  active: true,
  archived: false,
  isTest: true,
  minNights: 1,
  maxNights: 60,
  seasonalRates: [],
  ...overrides,
});

describe("rate plan undo", () => {
  it("restores active state on the current refreshed row", () => {
    const original = plan();
    const current = plan({ active: false, nightlyRateMinor: 13000 });
    expect(resolveRatePlanForUndo([current], original)).toBe(current);
    expect(ratePlanWithUndoneState(current, original)).toMatchObject({
      id: "server-plan",
      active: true,
      archived: false,
      nightlyRateMinor: 13000,
    });
  });

  it("resolves a client id remapped by the server when identity is unique", () => {
    const original = plan({ id: "rate-client-id" });
    const current = plan({ active: false });
    expect(resolveRatePlanForUndo([current], original)).toBe(current);
  });

  it("does not guess when the identity fallback is ambiguous or missing", () => {
    const original = plan({ id: "missing" });
    expect(resolveRatePlanForUndo([], original)).toBeNull();
    expect(resolveRatePlanForUndo([plan({ id: "a" }), plan({ id: "b" })], original)).toBeNull();
  });

  it("restores archived state without overwriting current plan fields", () => {
    const original = plan({ active: false, archived: true });
    const current = plan({ active: true, archived: false, depositPercent: 25 });
    expect(ratePlanWithUndoneState(current, original)).toMatchObject({
      active: false,
      archived: true,
      depositPercent: 25,
    });
  });
});

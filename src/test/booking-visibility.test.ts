import { describe, it, expect } from "vitest";
import { bookingVisibilityIssues } from "@/lib/booking/engine";
import type { BookingData } from "@/lib/booking/types";

const base = (over: { active?: boolean; rate?: number; rateActive?: boolean; status?: string } = {}) => ({
  categories: [{ id: "c", name: { en: "C" }, description: { en: "" }, maxOccupancy: 2, beds: "", amenities: [], photos: [], active: over.active ?? true }],
  rooms: [{ id: "r", categoryId: "c", label: "1", active: true, status: over.status ?? "in_service" }],
  ratePlans: [{ id: "p", categoryId: "c", name: { en: "P" }, nightlyRateMinor: over.rate ?? 150000, cancellation: "flexible", payment: "pay_at_property", depositPercent: 0, active: over.rateActive ?? true }],
}) as unknown as BookingData;

describe("room type shown on booking page", () => {
  it("is shown when switched on, priced and with a room in service", () => {
    expect(bookingVisibilityIssues(base(), "c")).toEqual([]);
  });
  it("is hidden while switched off", () => {
    expect(bookingVisibilityIssues(base({ active: false }), "c")).toEqual(["inactive"]);
  });
  it("is hidden without an active price above zero", () => {
    expect(bookingVisibilityIssues(base({ rate: 0 }), "c")).toEqual(["no_rate"]);
    expect(bookingVisibilityIssues(base({ rateActive: false }), "c")).toEqual(["no_rate"]);
  });
  it("is hidden when its only room is under maintenance", () => {
    expect(bookingVisibilityIssues(base({ status: "maintenance" }), "c")).toEqual(["no_rooms"]);
  });
});

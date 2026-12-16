import { describe, it, expect } from "vitest";
import { seedBookingData } from "./fixtures/booking-fixture";
import { enrichBookingDemo } from "./fixtures/booking-demo-fixture";
import { financeSummary, reservationFinance } from "../lib/booking/finance";
import { connectedSiteData, applySiteChanges } from "../lib/dashboard-data";
import { seedData } from "../lib/store";

describe("Integrated local dashboard", () => {
  it("creates realistic linked data without duplicates or lost owner edits", () => {
    const data = enrichBookingDemo(seedBookingData());
    expect(data.reservations.length).toBe(8);
    expect(enrichBookingDemo(data)).toEqual(data);
    expect(data.reservations.every((r) => data.categories.some((c) => c.id === r.categoryId))).toBe(
      true,
    );
  });
  it("excludes failed and pending payments and only counts completed refunds", () => {
    const data = enrichBookingDemo(seedBookingData());
    const summary = financeSummary(data);
    expect(summary.collected).toBe(
      data.payments
        .filter((p) => p.kind === "payment" && p.status === "succeeded")
        .reduce((s, p) => s + p.amountMinor, 0),
    );
    expect(summary.refunded).toBe(
      data.payments
        .filter((p) => p.kind === "refund" && p.status === "refund_completed")
        .reduce((s, p) => s + p.amountMinor, 0),
    );
    expect(summary.pendingRefund).toBeGreaterThan(0);
    expect(summary.net).toBe(summary.collected - summary.refunded);
    const refunded = data.reservations.find((r) => r.status === "refunded");
    if (!refunded) throw Error("Missing scenario");
    expect(reservationFinance(data, refunded).outstanding).toBe(0);
    expect(reservationFinance(data, refunded).net).toBe(0);
  });
  it("computes debts per reservation, not by subtracting unrelated collections", () => {
    const data = enrichBookingDemo(seedBookingData());
    const summary = financeSummary(data);
    expect(summary.outstanding).toBe(
      data.reservations.reduce((s, r) => s + reservationFinance(data, r).outstanding, 0),
    );
    expect(summary.outstanding).not.toBe(summary.booked - summary.collected);
  });
  it("connects website room and settings edits to booking records", () => {
    const booking = seedBookingData();
    const site = connectedSiteData(seedData(), booking);
    expect(site.rooms.length).toBe(3);
    const room = site.rooms[0];
    if (!room) throw Error("Missing room");
    const next = {
      ...site,
      rooms: site.rooms.map((r) =>
        r.id === room.id
          ? { ...r, name: { ...r.name, en: "Edited room" }, baseRateEGP: 1700, inventory: 2 }
          : r,
      ),
      settings: {
        ...site.settings,
        checkInTime: "15:00",
        contact: { ...site.settings.contact, email: "owner@example.invalid" },
      },
    };
    const updated = applySiteChanges(booking, site, next);
    expect(updated.categories[0]?.name.en).toBe("Edited room");
    expect(updated.settings.checkInTime).toBe("15:00");
    expect(updated.settings.contactEmail).toBe("owner@example.invalid");
    // The edit updates the category's cheapest active rate plan; other plans keep their rates.
    expect(
      updated.ratePlans
        .filter((p) => p.categoryId === room.id && p.active)
        .some((p) => p.nightlyRateMinor === 170000),
    ).toBe(true);
    expect(connectedSiteData(next, updated).rooms[0]?.baseRateEGP).toBe(1200);
    expect(updated.rooms.filter((r) => r.categoryId === room.id && r.active)).toHaveLength(2);
  });
});

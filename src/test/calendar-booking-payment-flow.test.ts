import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("availability calendar clarity", () => {
  it("explains free/total counts and shows selected day details", () => {
    const calendar = read("src/components/admin/AvailabilityCalendar.tsx");
    expect(calendar).toContain('dc("calendarCountHint")');
    expect(calendar).toContain('dc("calendarFreeOfTotal")');
    expect(calendar).toContain('aria-label={dc("calendarSelectedDay")}');
    expect(calendar).toContain("selectedCategoryDay.bookedRooms");
    expect(calendar).toContain("selectedCategoryDay.closedRooms");
    expect(calendar).toContain("gridTemplateColumns: GRID_COLUMNS");
    expect(calendar).toContain("minHeight: 54");
  });
});

describe("booking card payment choice", () => {
  it("asks only for manual bookings with a payable balance", () => {
    const reservations = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(reservations).toContain(
      'const isManual = reservation.source === "staff" || reservation.sourceChannel !== "website"',
    );
    expect(reservations).toContain("canWrite &&");
    expect(reservations).toContain("balanceMinor > 0");
    expect(reservations).toContain("setPaymentChoice(reservation.id)");
    expect(reservations).toContain('setDetailPaymentMode("full")');
  });

  it("routes Tab to existing details and manual to a simple payment form", () => {
    const reservations = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(reservations).toContain('setDetailPaymentMode("tab")');
    expect(reservations).toContain('id="reservation-tab-payment"');
    expect(reservations).toContain('setDetailPaymentMode("manual")');
    expect(reservations).toContain('if (paymentMode === "manual")');
    expect(reservations).toContain('o("manualPaymentTitle")');
    expect(reservations).toContain("recordPayment(e)");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reservationText } from "@/lib/booking/reservation-copy";
import { loadTupleCopy } from "@/lib/tuple-copy";
import { reservationPaymentState } from "@/lib/booking/payment-state";
import type { BookingData, Reservation } from "@/lib/booking/types";

describe("confirmation amount breakdown", () => {
  it("shows deposit due now plus the hotel remainder, never the full outstanding total again", () => {
    const source = readFileSync("src/routes/book.confirmation.$ref.tsx", "utf8");
    expect(source).toContain('rc("depositDueNow")');
    expect(source).toContain('rc("remainingAtHotel")');
    expect(source).toContain("price(payment.propertyBalanceMinor)");
    expect(source).not.toContain("payment.outstandingMinor");
    expect(source).not.toContain('bc("adm.res.balance")');
  });

  it("splits USD 34.20 into 8.55 due now and 25.65 at the hotel, paid zero", () => {
    const reservation = {
      id: "r-amounts",
      status: "awaiting_payment",
      price: { totalMinor: 3420, depositMinor: 855, balanceMinor: 2565, taxMinor: 0, feesMinor: 0 },
      ratePlanSnapshot: { payment: "deposit" },
    } as unknown as Reservation;
    const data = { reservations: [reservation], payments: [] } as unknown as BookingData;
    const payment = reservationPaymentState(data, reservation);
    expect(payment).toMatchObject({
      totalMinor: 3420,
      paidMinor: 0,
      dueNowMinor: 855,
      propertyBalanceMinor: 2565,
    });
    expect(payment.paidMinor + payment.dueNowMinor + payment.propertyBalanceMinor).toBe(3420);
  });

  it("labels the two amounts in English and Arabic", async () => {
    await loadTupleCopy("ar");
    expect(reservationText("en", "depositDueNow")).toBe("Deposit due now");
    expect(reservationText("en", "remainingAtHotel")).toBe("Remaining at the hotel");
    expect(reservationText("ar", "depositDueNow")).toBe("العربون المستحق الآن");
    expect(reservationText("ar", "remainingAtHotel")).toBe("المتبقي في الفندق");
  });
});

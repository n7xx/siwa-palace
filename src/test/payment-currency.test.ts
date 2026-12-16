import { describe, it, expect } from "vitest";
import { seedBookingData } from "./fixtures/booking-fixture";
import { enrichBookingDemo } from "./fixtures/booking-demo-fixture";
import { financeByCurrency, reservationFinance } from "../lib/booking/finance";
import { createRefundRecords, paymentQuote } from "../lib/booking/payment-currency";
import type { Currency } from "../lib/types";
import { formatMinor } from "../lib/booking/copy";

const rates: Record<Currency, number> = { EGP: 1, USD: 0.02, EUR: 0.018, GBP: 0.015 };
function setup() {
  const data = enrichBookingDemo(seedBookingData());
  const reservation = data.reservations[0];
  if (!reservation) throw new Error("Missing fixture");
  const res = {
    ...reservation,
    status: "confirmed" as const,
    price: { ...reservation.price, totalMinor: 100000, depositMinor: 30000 },
  };
  data.reservations = [res];
  data.payments = [];
  return { data, reservation: res };
}
describe("Payment currencies and frozen accounting", () => {
  it("quotes supported currencies and rejects invalid rates or tiny amounts", () => {
    expect(paymentQuote(100001, "USD", rates)).toEqual({
      currency: "USD",
      amountMinor: 2000,
      baseAmountMinor: 100001,
      exchangeRate: 0.02,
    });
    for (const currency of ["EGP", "USD", "EUR", "GBP"] as const)
      expect(Number.isSafeInteger(paymentQuote(99999, currency, rates).amountMinor)).toBe(true);
    expect(() => paymentQuote(100, "USD", { ...rates, USD: 0 })).toThrow();
    expect(() => paymentQuote(1, "USD", rates)).toThrow();
    expect(() => paymentQuote(0, "EGP", rates)).toThrow();
  });
  it("keeps receipts separate and settles frozen EGP after persistence", () => {
    const { data, reservation } = setup();
    data.payments.push({
      id: "usd",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(30000, "USD", rates),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "eur",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(70000, "EUR", rates),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "failed",
      reservationId: reservation.id,
      kind: "payment",
      currency: "USD",
      amountMinor: 500,
      status: "failed",
      createdAt: "",
      method: "cash",
    });
    expect(reservationFinance(data, reservation).net).toBe(100000);
    expect(reservationFinance(data, reservation).outstanding).toBe(0);
    expect(financeByCurrency(data).find((r) => r.currency === "USD")?.collected).toBe(600);
    expect(financeByCurrency(data).find((r) => r.currency === "EUR")?.collected).toBe(1260);
    expect(reservationFinance(JSON.parse(JSON.stringify(data)), reservation).net).toBe(100000);
  });
  it("refunds original currency/rate with exact base rounding and no duplicates", () => {
    const { data, reservation } = setup();
    data.payments.push({
      id: "usd",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(30001, "USD", rates),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "gbp",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(69999, "GBP", rates),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    const refunds = createRefundRecords(data, reservation.id);
    expect(refunds.map((p) => p.currency)).toEqual(["USD", "GBP"]);
    expect(refunds[0]?.baseAmountMinor).toBe(30001);
    expect(refunds[0]?.exchangeRate).toBe(0.02);
    data.payments.push(...refunds);
    expect(createRefundRecords(data, reservation.id)).toHaveLength(0);
    expect(reservationFinance(data, reservation).net).toBe(0);
    expect(financeByCurrency(data).every((row) => row.net === 0)).toBe(true);
  });
  it("preserves legacy partial refunds and reserves pending refunds", () => {
    const { data, reservation } = setup();
    data.payments.push({
      id: "legacy",
      reservationId: reservation.id,
      kind: "payment",
      amountMinor: 100000,
      currency: "EGP",
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "old-refund",
      reservationId: reservation.id,
      kind: "refund",
      amountMinor: 20000,
      currency: "EGP",
      status: "refund_completed",
      createdAt: "",
      method: "cash",
    });
    expect(createRefundRecords(data, reservation.id)[0]?.amountMinor).toBe(80000);
    data.payments.push({
      id: "pending",
      reservationId: reservation.id,
      originalPaymentId: "legacy",
      kind: "refund",
      amountMinor: 10000,
      currency: "EGP",
      status: "refund_pending",
      createdAt: "",
      method: "cash",
    });
    expect(reservationFinance(data, reservation).net).toBe(80000);
    expect(reservationFinance(data, reservation).refundAvailable).toBe(70000);
    expect(createRefundRecords(data, reservation.id)[0]?.amountMinor).toBe(70000);
  });
  it("shows actual currency and cents", () => {
    expect(formatMinor(12345, "en", "USD")).toContain("123.45");
    expect(formatMinor(12345, "en", "EUR")).toContain("€");
    expect(formatMinor(12345, "en", "EGP")).toContain("123.45");
  });
});

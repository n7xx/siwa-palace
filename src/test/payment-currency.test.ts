import { describe, it, expect } from "vitest";
import { seedBookingData } from "./fixtures/booking-fixture";
import { enrichBookingDemo } from "./fixtures/booking-demo-fixture";
import { financeByCurrency, reservationFinance } from "../lib/booking/finance";
import { createRefundRecords, paymentQuote } from "../lib/booking/payment-currency";
import { formatMinor } from "../lib/booking/copy";
import { migrateV3, seedData } from "../lib/store";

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
describe("USD-only payments", () => {
  it("quotes USD only and rejects invalid amounts", () => {
    expect(paymentQuote(100001)).toEqual({
      currency: "USD",
      amountMinor: 100001,
      baseAmountMinor: 100001,
      exchangeRate: 1,
    });
    expect(() => paymentQuote(0)).toThrow();
    expect(() => paymentQuote(1.5)).toThrow();
  });
  it("settles USD receipts and ignores failed payments", () => {
    const { data, reservation } = setup();
    data.payments.push({
      id: "usd-1",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(30000),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "usd-2",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(70000),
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
    expect(financeByCurrency(data)).toEqual([
      { currency: "USD", collected: 100000, refunded: 0, pendingRefund: 0, net: 100000 },
    ]);
    expect(reservationFinance(JSON.parse(JSON.stringify(data)), reservation).net).toBe(100000);
  });
  it("refunds USD charges with no duplicates", () => {
    const { data, reservation } = setup();
    data.payments.push({
      id: "usd-1",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(30001),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "usd-2",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(69999),
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    const refunds = createRefundRecords(data, reservation.id);
    expect(refunds.map((p) => p.currency)).toEqual(["USD", "USD"]);
    expect(refunds[0]?.baseAmountMinor).toBe(30001);
    expect(refunds[0]?.exchangeRate).toBe(1);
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
      currency: "USD",
      status: "succeeded",
      createdAt: "",
      method: "cash",
    });
    data.payments.push({
      id: "old-refund",
      reservationId: reservation.id,
      kind: "refund",
      amountMinor: 20000,
      currency: "USD",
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
      currency: "USD",
      status: "refund_pending",
      createdAt: "",
      method: "cash",
    });
    expect(reservationFinance(data, reservation).net).toBe(80000);
    expect(reservationFinance(data, reservation).settledNet).toBe(70000);
    expect(reservationFinance(data, reservation).balanceMinor).toBe(30000);
    expect(reservationFinance(data, reservation).refundAvailable).toBe(70000);
    expect(createRefundRecords(data, reservation.id)[0]?.amountMinor).toBe(70000);
  });
  it("always shows USD and cents", () => {
    expect(formatMinor(12345, "en", "USD")).toContain("123.45");
    expect(formatMinor(12345, "en", "EUR")).toContain("$");
    expect(formatMinor(12345, "en", "EGP")).toContain("$");
  });
  it("migrates legacy local EGP values to USD and strips old fields", () => {
    const legacy = seedData();
    legacy.version = 3;
    legacy.rooms = [
      {
        id: "room-1",
        name: { en: "Room", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
        description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
        category: "double",
        capacity: 2,
        inventory: 1,
        baseRateUSD: 0,
        baseRateEGP: 1800,
        amenities: [],
        images: [],
        active: true,
      } as never,
    ];
    legacy.bookings = [
      {
        id: "booking-1",
        reference: "SP-TEST",
        roomId: "room-1",
        checkIn: "2027-01-01",
        checkOut: "2027-01-02",
        adults: 2,
        children: 0,
        rooms: 1,
        guestName: "Guest",
        guestEmail: "guest@example.test",
        guestPhone: "",
        notes: "",
        status: "pending",
        paymentState: "not_paid",
        paymentMethod: "pay_at_property",
        totalUSD: 0,
        totalEGP: 4104,
        nights: 1,
        createdAt: "",
        source: "manual",
      } as never,
    ];
    const migrated = migrateV3({
      ...legacy,
      settings: { ...legacy.settings, demoRates: { USD: 0.02 } },
    });
    expect(migrated.version).toBe(4);
    expect(migrated.rooms[0]?.baseRateUSD).toBe(36);
    expect(migrated.bookings[0]?.totalUSD).toBe(82.08);
    expect(migrated.rooms[0]).not.toHaveProperty("baseRateEGP");
    expect(migrated.bookings[0]).not.toHaveProperty("totalEGP");
    expect(migrated.settings).not.toHaveProperty("demoRates");
  });
});

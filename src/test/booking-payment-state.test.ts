import { describe, expect, it } from "vitest";
import { seedBookingData } from "./fixtures/booking-fixture";
import { quote, addCalendarDays, todayISO } from "@/lib/booking/engine";
import {
  canConfirmWithBalance,
  confirmBlockedByBalance,
  isOfflinePendingHold,
  reservationPaymentState,
} from "@/lib/booking/payment-state";
import { paymentQuote } from "@/lib/booking/payment-currency";
import type { PaymentKind, Reservation } from "@/lib/booking/types";

function setup(payment: PaymentKind, categoryId = "cat-sample-double") {
  const data = seedBookingData();
  const category = data.categories.find((c) => c.id === categoryId);
  const ratePlan = data.ratePlans.find((p) => p.categoryId === categoryId && p.payment === payment);
  if (!category || !ratePlan) throw new Error("Missing sample rate");
  const checkIn = addCalendarDays(todayISO(), 10);
  const checkOut = addCalendarDays(checkIn, 2);
  const input = {
    category,
    ratePlan,
    checkIn,
    checkOut,
    rooms: 1,
    adults: 2,
    children: 0,
    taxPercent: 14,
    serviceFeeMinor: 0,
  };
  const result = quote(input);
  if (!result.ok) throw new Error(result.error);
  const reservation: Reservation = {
    id: "r-price",
    reference: "SP-PRICE1",
    categoryId,
    roomId: null,
    ratePlanId: ratePlan.id,
    checkIn,
    checkOut,
    nights: 2,
    rooms: 1,
    adults: 2,
    children: 0,
    guest: {
      name: "Test guest",
      email: "guest@example.test",
      phone: "",
      country: "",
      arrivalTime: "",
      requests: "",
    },
    status: payment === "pay_at_property" ? "pending" : "awaiting_payment",
    price: result.price,
    ratePlanSnapshot: { name: ratePlan.name, cancellation: ratePlan.cancellation, payment },
    createdAt: "",
    updatedAt: "",
    notes: "",
  };
  data.reservations = [reservation];
  data.payments = [];
  return { data, reservation, input };
}

describe("Payment total versus online due for a two-night stay", () => {
  it("preserves USD 4,104 property booking price despite zero online due, without confirming it", () => {
    const { data, reservation } = setup("pay_at_property");
    expect(reservationPaymentState(data, reservation)).toMatchObject({
      state: "property",
      totalMinor: 410400,
      dueNowMinor: 0,
      paidMinor: 0,
      propertyBalanceMinor: 410400,
    });
    expect(reservation.status).toBe("pending");
  });
  it("full prepayment charges USD 3,420 from the frozen total even with a legacy zero deposit field", () => {
    const { data, reservation } = setup("full_prepay");
    reservation.price.depositMinor = 0;
    expect(reservationPaymentState(data, reservation)).toMatchObject({
      state: "payable",
      totalMinor: 342000,
      dueNowMinor: 342000,
      propertyBalanceMinor: 0,
    });
  });
  it("30% deposit charges USD 1,641.60 and leaves USD 3,830.40 for the property", () => {
    const { data, reservation } = setup("deposit", "cat-sample-triple");
    expect(reservationPaymentState(data, reservation)).toMatchObject({
      state: "payable",
      totalMinor: 547200,
      dueNowMinor: 164160,
      propertyBalanceMinor: 383040,
    });
  });
  it("subtracts only settled receipts and retains the booking total after payment and reload", () => {
    const { data, reservation } = setup("full_prepay");
    data.payments.push({
      id: "failed",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(342000),
      status: "failed",
      method: "cash",
      createdAt: "",
    });
    expect(reservationPaymentState(data, reservation).dueNowMinor).toBe(342000);
    data.payments.push({
      id: "partial",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(100000),
      status: "succeeded",
      method: "cash",
      createdAt: "",
    });
    expect(reservationPaymentState(data, reservation).dueNowMinor).toBe(242000);
    data.payments.push({
      id: "rest",
      reservationId: reservation.id,
      kind: "payment",
      ...paymentQuote(242000),
      status: "succeeded",
      method: "cash",
      createdAt: "",
    });
    const reloaded = JSON.parse(JSON.stringify(data));
    expect(reservationPaymentState(reloaded, reloaded.reservations[0])).toMatchObject({
      state: "paid",
      totalMinor: 342000,
      dueNowMinor: 0,
      paidMinor: 342000,
    });
  });
  it("a confirmed booking without a receipt is not treated as paid", () => {
    const { data, reservation } = setup("full_prepay");
    reservation.status = "confirmed";
    expect(reservationPaymentState(data, reservation)).toMatchObject({
      state: "payable",
      dueNowMinor: 342000,
    });
  });
  it("rejects zero or malformed stored prices and zero deposits instead of offering a free checkout", () => {
    const { data, reservation } = setup("deposit", "cat-sample-triple");
    reservation.price.depositMinor = 0;
    expect(reservationPaymentState(data, reservation).state).toBe("invalid");
    reservation.price.totalMinor = 0;
    expect(reservationPaymentState(data, reservation).state).toBe("invalid");
    reservation.price.totalMinor = Number.NaN;
    expect(reservationPaymentState(data, reservation).state).toBe("invalid");
  });
  it("does not reopen cancelled bookings for payment", () => {
    const { data, reservation } = setup("full_prepay");
    reservation.status = "cancelled";
    expect(reservationPaymentState(data, reservation).state).toBe("unavailable");
  });
  it("rejects zero deposit percentages and negative fees or taxes before booking creation", () => {
    const { input } = setup("deposit", "cat-sample-triple");
    expect(quote({ ...input, ratePlan: { ...input.ratePlan, depositPercent: 0 } }).ok).toBe(false);
    expect(quote({ ...input, serviceFeeMinor: -1 }).ok).toBe(false);
    expect(quote({ ...input, taxPercent: -100 }).ok).toBe(false);
  });
});

describe("Instinct #76 and #98 dashboard rules", () => {
  it("confirms deposit bookings once the deposit is settled, remainder at the property", () => {
    expect(canConfirmWithBalance("staff", "pay_at_property")).toBe(true);
    expect(canConfirmWithBalance("website", "deposit", 7695, 7695)).toBe(true);
    expect(canConfirmWithBalance("website", "deposit", 7694, 7695)).toBe(false);
    expect(canConfirmWithBalance("staff", "deposit", 7695, 7695)).toBe(true);
    expect(canConfirmWithBalance("staff", "full_prepay", 7695, 7695)).toBe(false);
    expect(canConfirmWithBalance("website", "pay_at_property")).toBe(false);
    expect(
      confirmBlockedByBalance({ source: "staff", payment: "pay_at_property", balanceMinor: 500 }),
    ).toBe(false);
    // SP-X4UF33 shape: total 307.80, 25% deposit 76.95 paid, 230.85 due
    // at the property. Confirmation must be available.
    expect(
      confirmBlockedByBalance({
        source: "website",
        payment: "deposit",
        balanceMinor: 23085,
        totalMinor: 30780,
        depositMinor: 7695,
        paidMinor: 7695,
      }),
    ).toBe(false);
    expect(
      confirmBlockedByBalance({
        source: "website",
        payment: "deposit",
        balanceMinor: 23086,
        totalMinor: 30780,
        depositMinor: 7695,
        paidMinor: 7694,
      }),
    ).toBe(true);
    expect(
      confirmBlockedByBalance({
        source: "website",
        payment: "full_prepay",
        balanceMinor: 23085,
        totalMinor: 30780,
        depositMinor: 7695,
        paidMinor: 7695,
      }),
    ).toBe(true);
  });

  it("recognizes a pending offline reservation with a deadline as a temporary hold", () => {
    const base = { source: "staff" as const, status: "pending" as const };
    expect(isOfflinePendingHold({ ...base, paymentDueAt: "2026-12-20T00:00:00Z" })).toBe(true);
    expect(isOfflinePendingHold({ ...base, paymentDueAt: null })).toBe(false);
    expect(
      isOfflinePendingHold({
        source: "website",
        status: "pending",
        paymentDueAt: "2026-12-20T00:00:00Z",
      }),
    ).toBe(false);
    expect(
      isOfflinePendingHold({
        source: "staff",
        status: "confirmed",
        paymentDueAt: "2026-12-20T00:00:00Z",
      }),
    ).toBe(false);
  });
});

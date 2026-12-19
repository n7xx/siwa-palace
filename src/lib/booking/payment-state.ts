import type { BookingData, Reservation } from "./types";
import { reservationFinance } from "./finance";

/** A booking total is never the same thing as the amount still payable online. */
export function reservationPaymentState(data: BookingData, reservation: Reservation) {
  const financial = reservationFinance(data, reservation);
  const { totalMinor, depositMinor } = reservation.price;
  const payment = reservation.ratePlanSnapshot.payment;
  const valid =
    Number.isSafeInteger(totalMinor) &&
    totalMinor > 0 &&
    Number.isSafeInteger(depositMinor) &&
    depositMinor >= 0 &&
    depositMinor <= totalMinor &&
    Number.isSafeInteger(financial.net) &&
    financial.net >= 0 &&
    (payment === "pay_at_property" ||
      payment === "full_prepay" ||
      (payment === "deposit" && depositMinor > 0));
  const targetMinor =
    payment === "full_prepay" ? totalMinor : payment === "deposit" ? depositMinor : 0;
  const active = ["pending", "awaiting_payment", "payment_failed", "confirmed"].includes(
    reservation.status,
  );
  // A cancelled (or otherwise finished) booking owes nothing: never
  // surface a due/outstanding/property balance for it, even when part
  // of the price was never collected. Paid/refunded stay auditable.
  const dueNowMinor = valid && active ? Math.max(0, targetMinor - financial.net) : 0;
  const outstandingMinor = valid && active ? Math.max(0, totalMinor - financial.net) : 0;
  const state = !valid
    ? "invalid"
    : !active
      ? "unavailable"
      : payment === "pay_at_property"
        ? "property"
        : dueNowMinor > 0
          ? "payable"
          : "paid";
  return {
    state,
    totalMinor,
    dueNowMinor,
    outstandingMinor,
    paidMinor: financial.net,
    propertyBalanceMinor: Math.max(0, outstandingMinor - dueNowMinor),
  };
}

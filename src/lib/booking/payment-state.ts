import type { BookingData, PaymentKind, Reservation } from "./types";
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

/**
 * Instinct #76, mirrored by the backend gate: only an offline
 * (staff-created) reservation whose frozen policy is pay-at-property may
 * be confirmed while a balance is still due. Deposit, full-prepay and
 * website reservations need a zero balance first.
 */
export function canConfirmWithBalance(
  source: string | null | undefined,
  payment: PaymentKind | string | null | undefined,
): boolean {
  return payment === "deposit" || (source === "staff" && payment === "pay_at_property");
}

export function confirmBlockedByBalance(input: {
  source: string | null | undefined;
  payment: PaymentKind | string | null | undefined;
  balanceMinor: number;
  dueNowMinor?: number;
}): boolean {
  if (input.payment === "deposit") return (input.dueNowMinor ?? input.balanceMinor) > 0;
  return input.balanceMinor > 0 && !canConfirmWithBalance(input.source, input.payment);
}

/** Instinct #98: a pending offline reservation is a temporary hold. */
export function isOfflinePendingHold(
  reservation: Pick<Reservation, "source" | "status" | "paymentDueAt">,
): boolean {
  return (
    reservation.source === "staff" &&
    reservation.status === "pending" &&
    typeof reservation.paymentDueAt === "string" &&
    reservation.paymentDueAt.length > 0
  );
}

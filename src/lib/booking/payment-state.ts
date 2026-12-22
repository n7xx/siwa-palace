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
 * A reservation may be confirmed with a balance still due at the
 * property when its frozen policy is offline pay-at-property, or when a
 * deposit policy's required deposit has been settled in full. Full
 * prepay still requires the whole total. Mirrors the backend gate.
 */
export function canConfirmWithBalance(
  source: string | null | undefined,
  payment: PaymentKind | string | null | undefined,
  paidMinor = 0,
  depositMinor = 0,
): boolean {
  if (source === "staff" && payment === "pay_at_property") return true;
  return (
    payment === "deposit" &&
    Number.isSafeInteger(paidMinor) &&
    Number.isSafeInteger(depositMinor) &&
    depositMinor > 0 &&
    paidMinor >= depositMinor
  );
}

export function confirmationTargetMinor(input: {
  source: string | null | undefined;
  payment: PaymentKind | string | null | undefined;
  totalMinor: number;
  depositMinor: number;
}): number {
  if (input.payment === "deposit") return input.depositMinor;
  if (input.payment === "pay_at_property" && input.source === "staff") return 0;
  return input.totalMinor;
}

export function confirmationDueMinor(input: {
  source: string | null | undefined;
  payment: PaymentKind | string | null | undefined;
  totalMinor: number;
  depositMinor: number;
  paidMinor: number;
}): number {
  return Math.max(0, confirmationTargetMinor(input) - input.paidMinor);
}

export function confirmBlockedByBalance(input: {
  source: string | null | undefined;
  payment: PaymentKind | string | null | undefined;
  balanceMinor: number;
  totalMinor?: number;
  depositMinor?: number;
  paidMinor?: number;
}): boolean {
  const totalMinor = input.totalMinor ?? input.balanceMinor + (input.paidMinor ?? 0);
  const paidMinor = input.paidMinor ?? Math.max(0, totalMinor - input.balanceMinor);
  const targetMinor = confirmationTargetMinor({
    source: input.source,
    payment: input.payment,
    totalMinor,
    depositMinor: input.depositMinor ?? 0,
  });
  return paidMinor < targetMinor;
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

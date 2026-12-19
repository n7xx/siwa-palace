import type { BookingData, Reservation } from "./types";
import { BLOCKING_STATUSES } from "./engine";
import { paymentBaseMinor } from "./payment-currency";

/** Only settled movements count as money; balances are calculated per booking. */
export function reservationFinance(data: BookingData, reservation: Reservation) {
  const movements = data.payments.filter((p) => p.reservationId === reservation.id);
  const collected = movements
    .filter((p) => p.kind === "payment" && p.status === "succeeded")
    .reduce((sum, p) => sum + paymentBaseMinor(p), 0);
  const refunded = movements
    .filter((p) => p.kind === "refund" && p.status === "refund_completed")
    .reduce((sum, p) => sum + paymentBaseMinor(p), 0);
  const pendingRefund = movements
    .filter((p) => p.kind === "refund" && p.status === "refund_pending")
    .reduce((sum, p) => sum + paymentBaseMinor(p), 0);
  const net = collected - refunded;
  // Confirmation uses settled net: a pending refund already reserves money,
  // matching the backend ledger gate.
  const settledNet = net - pendingRefund;
  const active = BLOCKING_STATUSES.includes(reservation.status);
  // A cancelled reservation owes nothing: its balance is zero and it is
  // excluded from every balance total built on this helper, even when
  // part of the price was never collected. Money actually collected
  // still shows in collected/net so refunds stay auditable.
  const cancelled = reservation.status === "cancelled";
  return {
    collected,
    refunded,
    pendingRefund,
    net,
    settledNet,
    balanceMinor: cancelled ? 0 : Math.max(0, reservation.price.totalMinor - settledNet),
    outstanding: active ? Math.max(0, reservation.price.totalMinor - settledNet) : 0,
    refundAvailable: Math.max(0, net - pendingRefund),
    booked: active ? reservation.price.totalMinor : 0,
    tax: active ? reservation.price.taxMinor : 0,
    fees: active ? reservation.price.feesMinor : 0,
  };
}

/** USD-only payment account. */
export function financeByCurrency(data: BookingData) {
  const rows = data.payments.filter((p) => p.currency === "USD");
  const collected = rows
    .filter((p) => p.kind === "payment" && p.status === "succeeded")
    .reduce((s, p) => s + p.amountMinor, 0);
  const refunded = rows
    .filter((p) => p.kind === "refund" && p.status === "refund_completed")
    .reduce((s, p) => s + p.amountMinor, 0);
  const pendingRefund = rows
    .filter((p) => p.kind === "refund" && p.status === "refund_pending")
    .reduce((s, p) => s + p.amountMinor, 0);
  return [{ currency: "USD", collected, refunded, pendingRefund, net: collected - refunded }];
}

export function financeSummary(data: BookingData) {
  return data.reservations.reduce(
    (total, r) => {
      const row = reservationFinance(data, r);
      for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += row[key];
      return total;
    },
    {
      collected: 0,
      refunded: 0,
      pendingRefund: 0,
      net: 0,
      settledNet: 0,
      balanceMinor: 0,
      outstanding: 0,
      refundAvailable: 0,
      booked: 0,
      tax: 0,
      fees: 0,
    },
  );
}

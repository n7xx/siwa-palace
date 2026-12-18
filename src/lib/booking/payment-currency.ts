import type { BookingData, PaymentRecord } from "./types";
import { makeId } from "./engine";

export function isPaymentCurrency(value: string): value is "USD" {
  return value === "USD";
}

export function paymentQuote(baseAmountMinor: number) {
  if (!Number.isSafeInteger(baseAmountMinor) || baseAmountMinor <= 0)
    throw new Error("Invalid payment quote");
  return {
    currency: "USD" as const,
    amountMinor: baseAmountMinor,
    baseAmountMinor,
    exchangeRate: 1,
  };
}

/** Never revalue historical movements using today's configured rates. */
export function paymentBaseMinor(payment: PaymentRecord): number {
  if (Number.isSafeInteger(payment.baseAmountMinor) && (payment.baseAmountMinor ?? -1) >= 0)
    return payment.baseAmountMinor ?? 0;
  return payment.currency === "USD" ? payment.amountMinor : 0;
}

/** Refund USD charges only. */
export function refundablePayments(data: BookingData, reservationId: string) {
  const payments = data.payments.filter(
    (p) => p.reservationId === reservationId && p.currency === "USD",
  );
  const refunds = payments.filter(
    (p) => p.kind === "refund" && ["refund_completed", "refund_pending"].includes(p.status),
  );
  const legacy = new Map<string, { amount: number; base: number }>();
  for (const refund of refunds.filter((p) => !p.originalPaymentId)) {
    const row = legacy.get(refund.currency) ?? { amount: 0, base: 0 };
    row.amount += refund.amountMinor;
    row.base += paymentBaseMinor(refund);
    legacy.set(refund.currency, row);
  }
  return payments
    .filter((p) => p.kind === "payment" && p.status === "succeeded")
    .flatMap((payment) => {
      const linked = refunds.filter((r) => r.originalPaymentId === payment.id);
      const remaining = Math.max(
        0,
        payment.amountMinor - linked.reduce((sum, r) => sum + r.amountMinor, 0),
      );
      const baseRemaining = Math.max(
        0,
        paymentBaseMinor(payment) - linked.reduce((sum, r) => sum + paymentBaseMinor(r), 0),
      );
      const old = legacy.get(payment.currency) ?? { amount: 0, base: 0 };
      const used = Math.min(remaining, old.amount);
      const baseUsed = Math.min(baseRemaining, old.base);
      legacy.set(payment.currency, { amount: old.amount - used, base: old.base - baseUsed });
      const amountMinor = remaining - used;
      const baseAmountMinor = baseRemaining - baseUsed;
      if (amountMinor <= 0) return [];
      return [{ payment, amountMinor, baseAmountMinor }];
    });
}

export function createRefundRecords(data: BookingData, reservationId: string): PaymentRecord[] {
  return refundablePayments(data, reservationId).map(
    ({ payment, amountMinor, baseAmountMinor }) => ({
      id: makeId("pay"),
      reservationId,
      kind: "refund",
      amountMinor,
      currency: "USD",
      baseAmountMinor,
      exchangeRate: 1,
      originalPaymentId: payment.id,
      status: "refund_completed",
      createdAt: new Date().toISOString(),
      method: payment.method,
    }),
  );
}

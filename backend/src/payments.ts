import type { PoolClient } from "pg";

/**
 * Payment-ledger invariants shared by the manual payment routes and the
 * staff reservation-status route.
 *
 * Money model (mirrors src/lib/booking/finance.ts + payment-currency.ts):
 * - Operational money is USD only: amountMinor == baseAmountMinor and
 *   exchangeRate == 1. Other currencies exist only in the dashboard converter.
 * - Settled net = succeeded payments - refunds reserved
 *   (refund_pending + refund_completed), all in base minor. A pending
 *   refund already reserves money, so it counts against every ceiling.
 * - Pending payments are not settled, but they reserve headroom against
 *   the reservation total so two pending rows cannot both settle past it.
 */

export const PAYABLE_RESERVATION_STATUSES = [
  "pending",
  "awaiting_payment",
  "payment_failed",
  "confirmed",
] as const;

export interface PaymentAmounts {
  currency: string;
  amountMinor: number;
  baseAmountMinor: number;
  exchangeRate: number;
}

/** USD-only consistency: exact amount/base and rate 1. */
export function isConsistentConversion(value: PaymentAmounts): boolean {
  const { currency, amountMinor, baseAmountMinor, exchangeRate } = value;
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    !Number.isSafeInteger(baseAmountMinor) ||
    baseAmountMinor <= 0 ||
    !Number.isFinite(exchangeRate) ||
    exchangeRate <= 0
  ) {
    return false;
  }
  return currency === "USD" && exchangeRate === 1 && baseAmountMinor === amountMinor;
}

/** Refunds use the same USD rate (1) as the original. */
export function refundRateMatchesOriginal(refundRate: number, originalRate: number): boolean {
  if (!Number.isFinite(refundRate) || !Number.isFinite(originalRate) || originalRate <= 0) {
    return false;
  }
  return refundRate === 1 && originalRate === 1;
}

export interface LedgerTotals {
  /** Succeeded payments, base minor. */
  collectedBase: number;
  /** refund_pending + refund_completed, base minor. */
  refundReservedBase: number;
  /** refund_completed only, base minor. */
  refundCompletedBase: number;
  /** refund_pending only, base minor. */
  refundPendingBase: number;
  /** Pending payments, base minor (reserved headroom, not settled). */
  pendingBase: number;
  /** collected - refundReserved. */
  netBase: number;
}

export async function ledgerTotals(
  client: PoolClient,
  reservationId: string,
): Promise<LedgerTotals> {
  const rows = await client.query<{
    collected: string;
    refund_reserved: string;
    refund_completed: string;
    refund_pending: string;
    pending: string;
  }>(
    `SELECT
       COALESCE(sum(base_amount_minor) FILTER
         (WHERE kind = 'payment' AND status = 'succeeded'), 0)::text AS collected,
       COALESCE(sum(base_amount_minor) FILTER
         (WHERE kind = 'refund' AND status IN ('refund_pending','refund_completed')), 0)::text
         AS refund_reserved,
       COALESCE(sum(base_amount_minor) FILTER
         (WHERE kind = 'refund' AND status = 'refund_completed'), 0)::text AS refund_completed,
       COALESCE(sum(base_amount_minor) FILTER
         (WHERE kind = 'refund' AND status = 'refund_pending'), 0)::text AS refund_pending,
       COALESCE(sum(base_amount_minor) FILTER
         (WHERE kind = 'payment' AND status = 'pending'), 0)::text AS pending
     FROM payments WHERE reservation_id = $1`,
    [reservationId],
  );
  const row = rows.rows[0];
  const collectedBase = Number(row?.collected ?? 0);
  const refundReservedBase = Number(row?.refund_reserved ?? 0);
  return {
    collectedBase,
    refundReservedBase,
    refundCompletedBase: Number(row?.refund_completed ?? 0),
    refundPendingBase: Number(row?.refund_pending ?? 0),
    pendingBase: Number(row?.pending ?? 0),
    netBase: collectedBase - refundReservedBase,
  };
}

/** Valid reservation total in base minor, or null when the price is unusable. */
export function reservationTotalMinor(price: unknown): number | null {
  const total = Number((price as { totalMinor?: unknown } | null)?.totalMinor ?? 0);
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

/** External OTA channels whose stays must be fully settled to confirm. */
export const EXTERNAL_OTA_CHANNELS = ["booking_com", "expedia"] as const;

export function isExternalOtaChannel(sourceChannel: unknown): boolean {
  return (EXTERNAL_OTA_CHANNELS as readonly unknown[]).includes(sourceChannel);
}

/**
 * Amount that must be settled before staff may confirm: the full total for
 * external OTA stays (Booking.com / Expedia balance must be zero, whatever
 * the rate-plan snapshot says), full total for full_prepay, the deposit for
 * deposit plans, nothing for pay_at_property (confirming a pay-at-property
 * request before any ledger entry is the normal workflow). Legacy rows
 * without a snapshot payment kind fall back to a positive frozen deposit,
 * else zero.
 */
export function confirmationDueMinor(
  price: unknown,
  snapshot: unknown,
  sourceChannel?: unknown,
): number | null {
  const total = reservationTotalMinor(price);
  if (isExternalOtaChannel(sourceChannel)) return total;
  const deposit = Number((price as { depositMinor?: unknown } | null)?.depositMinor ?? 0);
  const payment = (snapshot as { payment?: unknown } | null)?.payment;
  if (payment === "pay_at_property") return 0;
  if (payment === "full_prepay") return total;
  if (payment === "deposit") {
    return Number.isSafeInteger(deposit) && deposit > 0 && total !== null && deposit <= total
      ? deposit
      : null;
  }
  if (Number.isSafeInteger(deposit) && deposit > 0) {
    return total !== null && deposit <= total ? deposit : null;
  }
  return 0;
}

/**
 * Allowed payment status transitions. Settled money is never silently
 * downgraded: succeeded -> pending and refund_completed -> refund_pending
 * are refused; corrections go through a refund record or, when no refund
 * references the payment, succeeded -> failed. Same-status is a no-op.
 */
export const PAYMENT_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["succeeded", "failed"],
  failed: ["pending"],
  succeeded: ["failed"],
  refund_pending: ["refund_completed"],
  refund_completed: [],
};

export function paymentTransitionAllowed(from: string, to: string): boolean {
  return from === to || (PAYMENT_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

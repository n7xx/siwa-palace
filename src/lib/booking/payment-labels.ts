import type { PaymentStatus } from "./types";

/** Dashboard copy key for each recorded payment status. */
export function paymentStatusKey(status: PaymentStatus) {
  return status === "failed" ? ("paymentFailed" as const) : status;
}

import type { ReservationStatus } from "./types";

export type TabVerifyBlocker =
  "deadline" | "reference" | "amount" | "egpEquivalent" | "checks" | "busy";

export interface TabVerifyInput {
  status: ReservationStatus;
  paymentDueAt: string | null;
  reference: string;
  amount: string;
  currency: "EGP" | "USD";
  egpEquivalent: string;
  checks: readonly boolean[];
  busy: boolean;
}

function positiveMoney(value: string): boolean {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0;
}

/**
 * The verify button stays disabled until every reason returned here is gone.
 * Keeping this pure lets the panel explain the exact missing work instead of
 * leaving staff to guess why a grey button will not respond.
 */
export function tabVerifyBlockers(input: TabVerifyInput): TabVerifyBlocker[] {
  const blockers: TabVerifyBlocker[] = [];
  if (input.status !== "awaiting_payment" || !input.paymentDueAt) blockers.push("deadline");
  if (!input.reference.trim()) blockers.push("reference");
  if (!positiveMoney(input.amount)) blockers.push("amount");
  if (input.currency === "USD" && !positiveMoney(input.egpEquivalent)) {
    blockers.push("egpEquivalent");
  }
  if (!input.checks.every(Boolean)) blockers.push("checks");
  if (input.busy) blockers.push("busy");
  return blockers;
}

/**
 * Four staff steps: prepare, create/send, verify in Tab, record here.
 * Step 2 cannot be detected from Tab, so the focus moves to step 3 only
 * when staff starts the verification checklist or payment fields.
 */
export function tabCurrentStep(input: {
  status: ReservationStatus;
  checks: readonly boolean[];
  verificationStarted: boolean;
}): 1 | 2 | 3 | 4 {
  if (input.status !== "awaiting_payment") return 1;
  if (input.checks.every(Boolean)) return 4;
  return input.verificationStarted ? 3 : 2;
}

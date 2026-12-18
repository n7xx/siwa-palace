export interface TabReceiptAllocationInput {
  paymentId: string;
  amountMinor: number;
}

export interface TabReceiptInput {
  receivedOn: string;
  grossAmountMinor: number;
  feeAmountMinor: number;
  externalReference: string;
  note?: string;
  allocations?: TabReceiptAllocationInput[];
}

export function validateTabReceiptAllocations(
  grossAmountMinor: number,
  allocations: TabReceiptAllocationInput[],
): string | null {
  const seen = new Set<string>();
  let total = 0;
  for (const allocation of allocations) {
    if (!allocation.paymentId || seen.has(allocation.paymentId)) return "duplicate_allocation";
    if (!Number.isSafeInteger(allocation.amountMinor) || allocation.amountMinor <= 0) {
      return "invalid_allocation_amount";
    }
    seen.add(allocation.paymentId);
    total += allocation.amountMinor;
    if (!Number.isSafeInteger(total) || total > grossAmountMinor) {
      return "allocations_exceed_receipt";
    }
  }
  return null;
}

export function tabReceiptNetMinor(grossAmountMinor: number, feeAmountMinor: number): number {
  return grossAmountMinor - feeAmountMinor;
}

export function sameTabReceipt(
  existing: {
    received_on: string;
    gross_amount_minor: string | number;
    fee_amount_minor: string | number;
    note: string;
    voided_at: Date | string | null;
  },
  input: TabReceiptInput,
): boolean {
  return (
    !existing.voided_at &&
    String(existing.received_on).slice(0, 10) === input.receivedOn &&
    Number(existing.gross_amount_minor) === input.grossAmountMinor &&
    Number(existing.fee_amount_minor) === input.feeAmountMinor &&
    existing.note === (input.note ?? "")
  );
}

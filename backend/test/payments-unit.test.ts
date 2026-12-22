import { test } from "node:test";
import assert from "node:assert/strict";
import {
  confirmationDueMinor,
  isConsistentConversion,
  paymentTransitionAllowed,
  refundRateMatchesOriginal,
  reservationTotalMinor,
} from "../src/payments.js";
import { isUuid, parseBooleanFilter } from "../src/validation.js";

test("conversion: USD exact only, non-USD and copied base rejected", () => {
  assert.equal(
    isConsistentConversion({
      currency: "USD",
      amountMinor: 200000,
      baseAmountMinor: 200000,
      exchangeRate: 1,
    }),
    true,
  );
  assert.equal(
    isConsistentConversion({
      currency: "USD",
      amountMinor: 200000,
      baseAmountMinor: 100000,
      exchangeRate: 1,
    }),
    false,
  );
  assert.equal(
    isConsistentConversion({
      currency: "USD",
      amountMinor: 200000,
      baseAmountMinor: 200000,
      exchangeRate: 0.02,
    }),
    false,
  );
  assert.equal(
    isConsistentConversion({
      currency: "EGP",
      amountMinor: 50000,
      baseAmountMinor: 50000,
      exchangeRate: 1,
    }),
    false,
  );
  assert.equal(
    isConsistentConversion({
      currency: "USD",
      amountMinor: 1000,
      baseAmountMinor: 1000,
      exchangeRate: 0.02,
    }),
    false,
  );
  assert.equal(refundRateMatchesOriginal(0.02, 0.02), false);
  assert.equal(refundRateMatchesOriginal(1, 0.02), false);
  assert.equal(refundRateMatchesOriginal(1, 1), true);
});

test("confirmation due follows the frozen payment policy", () => {
  const price = { totalMinor: 30780, depositMinor: 7695 };
  assert.equal(confirmationDueMinor(price, "deposit", "website"), 7695);
  assert.equal(confirmationDueMinor(price, "full_prepay", "website"), 30780);
  assert.equal(confirmationDueMinor(price, "pay_at_property", "staff"), 0);
  assert.equal(confirmationDueMinor(price, "pay_at_property", "website"), 30780);
  assert.equal(confirmationDueMinor(price), 30780);
  assert.equal(confirmationDueMinor({ totalMinor: 200000, depositMinor: 0 }, "deposit"), null);
  assert.equal(confirmationDueMinor({ totalMinor: 200000 }, "deposit"), null);
  assert.equal(confirmationDueMinor({ totalMinor: 0 }, "deposit"), null);
  assert.equal(confirmationDueMinor({}, "deposit"), null);
  assert.equal(reservationTotalMinor({ totalMinor: "200000" }), 200000);
  assert.equal(reservationTotalMinor({}), null);
  assert.equal(reservationTotalMinor(null), null);
});

test("payment status transitions never downgrade settled money", () => {
  assert.equal(paymentTransitionAllowed("pending", "succeeded"), true);
  assert.equal(paymentTransitionAllowed("pending", "failed"), true);
  assert.equal(paymentTransitionAllowed("failed", "pending"), true);
  assert.equal(paymentTransitionAllowed("succeeded", "failed"), true);
  assert.equal(paymentTransitionAllowed("succeeded", "pending"), false);
  assert.equal(paymentTransitionAllowed("failed", "succeeded"), false);
  assert.equal(paymentTransitionAllowed("refund_pending", "refund_completed"), true);
  assert.equal(paymentTransitionAllowed("refund_completed", "refund_pending"), false);
  assert.equal(paymentTransitionAllowed("succeeded", "succeeded"), true);
});

test("uuid and boolean filter validation", () => {
  assert.equal(isUuid("123e4567-e89b-12d3-a456-426614174000"), true);
  assert.equal(isUuid("not-a-uuid"), false);
  assert.equal(isUuid(42), false);
  assert.equal(isUuid(undefined), false);
  assert.equal(parseBooleanFilter("true"), true);
  assert.equal(parseBooleanFilter("false"), false);
  assert.equal(parseBooleanFilter(undefined), undefined);
  assert.equal(parseBooleanFilter("yes"), null);
  assert.equal(parseBooleanFilter("1"), null);
  assert.equal(parseBooleanFilter(["true", "false"]), null);
});

import {
  sameTabReceipt,
  tabReceiptNetMinor,
  validateTabReceiptAllocations,
} from "../src/tab-ledger.js";

test("Tab receipts: allocation ceilings, duplicates, net and replay identity", () => {
  assert.equal(
    validateTabReceiptAllocations(10000, [
      { paymentId: "a", amountMinor: 6000 },
      { paymentId: "b", amountMinor: 4000 },
    ]),
    null,
  );
  assert.equal(
    validateTabReceiptAllocations(10000, [
      { paymentId: "a", amountMinor: 6000 },
      { paymentId: "a", amountMinor: 1 },
    ]),
    "duplicate_allocation",
  );
  assert.equal(
    validateTabReceiptAllocations(10000, [{ paymentId: "a", amountMinor: 10001 }]),
    "allocations_exceed_receipt",
  );
  assert.equal(tabReceiptNetMinor(10000, 290), 9710);
  assert.equal(
    sameTabReceipt(
      {
        received_on: "2026-12-18",
        gross_amount_minor: "10000",
        fee_amount_minor: "290",
        note: "",
        voided_at: null,
      },
      {
        receivedOn: "2026-12-18",
        grossAmountMinor: 10000,
        feeAmountMinor: 290,
        externalReference: "PAYOUT-1",
        note: "",
      },
    ),
    true,
  );
});

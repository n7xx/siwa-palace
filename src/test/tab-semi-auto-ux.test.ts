import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { tabCurrentStep, tabVerifyBlockers } from "@/lib/booking/tab-semi-auto-ux";
import { opsData } from "@/lib/tuple-copy/en-ops";

const base = {
  status: "awaiting_payment" as const,
  paymentDueAt: "2026-12-19T09:00:00.000Z",
  reference: "TAB-123",
  amount: "10.50",
  currency: "USD" as const,
  egpEquivalent: "570.00",
  checks: [true, true, true, true],
  busy: false,
};

describe("Tab Semi Auto staff workflow", () => {
  it("explains every missing verify requirement in order", () => {
    expect(
      tabVerifyBlockers({
        ...base,
        status: "pending",
        paymentDueAt: null,
        reference: " ",
        amount: "",
        egpEquivalent: "",
        checks: [true, false, false, false],
        busy: true,
      }),
    ).toEqual(["deadline", "reference", "amount", "egpEquivalent", "checks", "busy"]);
    expect(tabVerifyBlockers(base)).toEqual([]);
    expect(tabVerifyBlockers({ ...base, currency: "EGP", egpEquivalent: "" })).toEqual([]);
  });

  it("moves focus through prepare, send, verify, and record steps", () => {
    expect(
      tabCurrentStep({
        status: "pending",
        checks: [false, false, false, false],
        verificationStarted: false,
      }),
    ).toBe(1);
    expect(
      tabCurrentStep({
        status: "awaiting_payment",
        checks: [false, false, false, false],
        verificationStarted: false,
      }),
    ).toBe(2);
    expect(
      tabCurrentStep({
        status: "awaiting_payment",
        checks: [true, false, false, false],
        verificationStarted: true,
      }),
    ).toBe(3);
    expect(
      tabCurrentStep({
        status: "awaiting_payment",
        checks: [true, true, true, true],
        verificationStarted: true,
      }),
    ).toBe(4);
  });

  it("has step explanations, currency warning, outcome, and blocker copy", () => {
    expect(opsData.tabStep1Body).toContain("not confirmed yet");
    expect(opsData.tabStep2Body).toContain("Advance Booking Link");
    expect(opsData.tabCurrencyWarning).toContain("Never paste the EGP number into a USD field");
    expect(opsData.tabStep3Body).toContain("not proof");
    expect(opsData.tabWhatHappensBody).toContain("cannot be recorded twice");
    expect(opsData.tabVerifyBlockedTitle).toContain("complete");
    expect(opsData.customerDataReadOnly).toContain("read-only for staff");
    expect(opsData.customerDataAdminException).toContain("audit history");
  });

  it("keeps customer-supplied edits admin-only in the reservation detail UI", () => {
    const source = readFileSync("src/routes/_authenticated/admin.reservations.tsx", "utf8");
    expect(source).toContain("{canReschedule && role.isAdmin && (");
    expect(source).toContain("{role.isAdmin &&");
    expect(source).toContain('o("customerDataReadOnly")');
    expect(source).toContain('o("customerDataAdminException")');
    expect(source).toContain('aria-describedby="tab-verify-reasons"');
    expect(source).toContain("disabled={tabBlockers.length > 0}");
  });
});

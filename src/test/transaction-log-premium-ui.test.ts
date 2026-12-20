import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const payments = readFileSync("src/routes/_authenticated/admin.payments.tsx", "utf8");
const ledger = payments.slice(payments.indexOf('aria-label={dc("ledger")}'));

describe("transaction log deep premium UI", () => {
  it("uses transaction cards instead of the plain table", () => {
    expect(ledger).toContain("<ul");
    expect(ledger).toContain("ReceiptText");
    expect(ledger).toContain("ArrowDownLeft");
    expect(ledger).toContain("RotateCcw");
    expect(ledger).not.toContain("<table");
    expect(ledger).not.toContain("shadow-");
  });

  it("has clear segmented kind filters, status chips and filter reset", () => {
    expect(ledger).toContain('aria-label={bc("adm.pay.kind")}');
    expect(ledger).toContain('aria-label={bc("adm.pay.status")}');
    expect(ledger).toContain("aria-pressed={active}");
    expect(ledger).toContain('dc("clearFilters")');
    expect(ledger).toContain("usdPayments.filter");
  });

  it("shows filtered totals, signed amounts, status icons and reservation action", () => {
    expect(ledger).toContain("filteredIn");
    expect(ledger).toContain("filteredOut");
    expect(ledger).toContain('isRefund ? "−" : "+"');
    expect(ledger).toContain("StatusIcon");
    expect(ledger).toContain('dc("openReservation")');
    expect(ledger).toContain("dc(p.method)");
  });
});

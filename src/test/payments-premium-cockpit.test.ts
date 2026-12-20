import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("src/routes/_authenticated/admin.payments.tsx", "utf8");

describe("premium payments finance cockpit", () => {
  it("replaces the generic hero with an editorial header carrying real net and collected", () => {
    expect(source).not.toContain("size-14");
    expect(source).not.toContain("from-copper/20 via-transparent");
    expect(source).toContain("border-t-4 border-copper");
    expect(source.indexOf("price(finance.net)")).toBeLessThan(source.indexOf('role="tablist"'));
    expect(source).toContain("price(finance.collected)");
  });

  it("keeps tabs and filters in a sticky command bar with clear states", () => {
    expect(source).toContain("sticky top-16 z-20");
    expect(source).toContain('role="tablist"');
    expect(source).toContain("aria-selected={tab === item.id}");
    expect(source).toContain("bg-foreground px-5 font-extrabold text-background");
    expect(source).toContain("hover:bg-card hover:text-foreground");
    expect(source).toContain("focus-visible:ring-4 focus-visible:ring-copper/40");
    expect(source).toContain('type="search"');
    expect(source).toContain("onChange={(e) => setQuery(e.target.value)}");
    expect(source).toContain("onChange={(e) => setKind(e.target.value)}");
    expect(source).toContain("onChange={(e) => setStatus(e.target.value)}");
  });

  it("renders a divided KPI panel with relative bars from real finance data", () => {
    expect(source).toContain("grid grid-cols-2 gap-px");
    expect(source).toContain("xl:grid-cols-4");
    expect(source).toContain("Math.abs(kpi.amount) / kpiMax");
    expect(source).toContain("finance.pendingRefund");
    expect(source).toContain("finance.tax");
    expect(source).toContain("finance.fees");
    expect(source).toContain("finance.outstanding");
  });

  it("renders dense ledger rows with guest initial, status and amount hierarchy", () => {
    expect(source).toContain("guestName?.charAt(0)");
    expect(source).toContain("hover:bg-secondary/60 focus-within:bg-secondary/60");
    expect(source).toContain("dark:bg-rose-950");
    expect(source).toContain("dark:bg-amber-950");
    expect(source).toContain("dark:bg-emerald-950");
    expect(source).toContain("text-end text-base font-extrabold tabular-nums");
    expect(source).toContain('to="/admin/reservations"');
  });

  it("preserves export, CSV, Tab ledger and currency accounts wiring", () => {
    expect(source).toContain("<AdminExportButtons");
    expect(source).toContain("paymentSheet(data, rows, lang, range)");
    expect(source).toContain('"siwa-palace-financial-ledger.csv"');
    expect(source).toContain("paymentBaseMinor(p)");
    expect(source).toContain("<TabLedgerPanel />");
    expect(source).toContain("<CurrencyAccounts data={data} />");
    expect(source).toContain('p.currency === "USD"');
  });
});

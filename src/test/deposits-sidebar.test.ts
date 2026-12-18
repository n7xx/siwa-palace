import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("Deposits sidebar workspace", () => {
  it("is a staff operations page for deposit balances still owed", () => {
    const sidebar = read("src/routes/_authenticated/admin.tsx");
    const page = read("src/routes/_authenticated/admin.deposits.tsx");
    expect(sidebar).toContain('to: "/admin/deposits"');
    expect(sidebar).toContain('key: "adm.dep.title"');
    expect(sidebar).toContain("staff: true");
    expect(page).toContain("isDepositBalanceReservation");
    expect(page).toContain("apiCollectDepositBalance");
    expect(page).toContain('"adm.dep.collect"');
  });

  it("allows only the dedicated collect-balance route through the API proxy", () => {
    const proxy = read("src/lib/api/proxy.server.ts");
    const contracts = read("src/lib/api/contracts.ts");
    expect(proxy).toContain("collect-balance");
    expect(contracts).toContain("/collect-balance");
    expect(contracts).toContain("paidInFull");
  });
});

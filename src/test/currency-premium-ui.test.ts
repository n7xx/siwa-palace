import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const accounts = readFileSync("src/components/admin/CurrencyAccounts.tsx", "utf8");
const converter = readFileSync("src/components/admin/ExchangeRateConverter.tsx", "utf8");

describe("currency converter and USD account premium UI", () => {
  it("lays converter and account side by side instead of a tall empty panel", () => {
    expect(accounts).toContain("lg:grid-cols-5");
    expect(converter).toContain("lg:col-span-3");
    expect(accounts).toContain("Landmark");
    expect(accounts).toContain("from-primary to-primary/75");
    expect(accounts).not.toContain("max-w-md");
  });

  it("keeps converter compact with a clear result panel and swap control", () => {
    expect(converter).toContain("Coins");
    expect(converter).toContain("rounded-full bg-primary");
    expect(converter).toContain('data-testid="exchange-result"');
    expect(converter).toContain("from-primary/15");
    expect(converter).not.toContain("border-y border-border py-5");
  });
});

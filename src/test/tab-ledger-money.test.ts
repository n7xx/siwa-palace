import { describe, expect, it } from "vitest";
import { moneyToMinor } from "@/lib/tab-ledger-money";

describe("Tab ledger money parsing", () => {
  it("accepts thousands separators so a matched total can be saved", () => {
    expect(moneyToMinor("1,032.48")).toBe(103248);
    expect(moneyToMinor("1.032,48")).toBe(103248);
    expect(moneyToMinor("1032.48")).toBe(103248);
    expect(moneyToMinor("1032,48")).toBe(103248);
    expect(moneyToMinor("1,032")).toBe(103200);
    expect(moneyToMinor("1,032,480.00")).toBe(103248000);
  });

  it("accepts Arabic digits and separators", () => {
    expect(moneyToMinor("١٬٠٣٢٫٤٨")).toBe(103248);
    expect(moneyToMinor("٢٧٣٫٦٠")).toBe(27360);
  });

  it("rejects invalid amounts", () => {
    expect(moneyToMinor("")).toBeNaN();
    expect(moneyToMinor("abc")).toBeNaN();
    expect(moneyToMinor("-5")).toBeNaN();
    expect(moneyToMinor("1.234")).toBeNaN();
    expect(moneyToMinor("1,03,2.48")).toBeNaN();
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const book = readFileSync("src/routes/book.index.tsx", "utf8");

describe("Instinct 18-20 strict", () => {
  it("18 hides filters before results and defaults to all categories", () => {
    expect(book).toContain("results.length > 0 || catFilter");
    expect(book).toContain('<option value="">{bc("bk.results.allCategories")}</option>');
  });
  it("19 max-price label and field cannot truncate or trap filters", () => {
    expect(book).toContain("sm:w-48 sm:min-w-40");
    expect(book).toContain("w-full min-w-0");
    expect(book).toContain("Number.isFinite(next) && next > 0 ? next : 0");
    expect(book).not.toContain('placeholder={bc("bk.results.maxPrice")');
  });
  it("20 one clear room CTA and one distinct availability toggle per card", () => {
    expect(book.match(/bk\.results\.viewRoom/g)).toHaveLength(1);
    expect(book.match(/bk\.results\.seeAvailability/g)).toHaveLength(1);
  });
});

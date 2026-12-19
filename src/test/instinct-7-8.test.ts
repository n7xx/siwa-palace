import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateBookSearch, validateCheckoutSearch } from "@/routes/book";

describe("Instinct #7/#8 strict", () => {
  it("#8 marks impossible dates and out-of-range counts instead of substituting silently", () => {
    expect(
      validateBookSearch({ checkIn: "2026-02-31", checkOut: "2026-03-01", adults: 2 }),
    ).toEqual({ checkOut: "2026-03-01", adults: 2, invalidLink: "dates" });
    expect(validateBookSearch({ adults: 31 })).toEqual({ invalidLink: "guests" });
    expect(validateBookSearch({ children: 11 })).toEqual({ invalidLink: "guests" });
    expect(validateBookSearch({ rooms: 11 })).toEqual({ invalidLink: "guests" });
    expect(validateBookSearch({ adults: 25, children: 10 })).toEqual({
      adults: 25,
      children: 10,
      invalidLink: "guests",
    });
    expect(validateBookSearch({ adults: 2.5 })).toEqual({ invalidLink: "guests" });
  });

  it("#8 checkout links use the same validation as booking links", () => {
    expect(
      validateCheckoutSearch({
        categoryId: "double",
        ratePlanId: "flex",
        checkIn: "2027-02-31",
        adults: 999,
      }),
    ).toEqual({ categoryId: "double", ratePlanId: "flex", invalidLink: "dates" });
    expect(
      validateCheckoutSearch({
        categoryId: "double",
        checkIn: "2027-01-10",
        checkOut: "2027-01-09",
        adults: 2,
        children: 0,
        rooms: 1,
      }),
    ).toEqual({
      categoryId: "double",
      checkIn: "2027-01-10",
      checkOut: "2027-01-09",
      adults: 2,
      children: 0,
      rooms: 1,
    });
  });

  it("#8 pages reject past, inverted and over-60-night stays with a clear alert", () => {
    const book = readFileSync("src/routes/book.index.tsx", "utf8");
    const room = readFileSync("src/routes/book.room.$categoryId.tsx", "utf8");
    const checkout = readFileSync("src/routes/book.checkout.tsx", "utf8");
    expect(book).toContain("validateStaySearch(f, todayISO())");
    expect(book).toContain('invalidLink === "guests"');
    expect(room).toContain("validateStaySearch({ checkIn, checkOut, adults, children, rooms }");
    const validation = readFileSync("src/lib/booking/search-validation.ts", "utf8");
    expect(validation).toContain("nightsBetween(checkIn, checkOut) > 60");
    expect(validation).toContain('"bk.search.errPastCheckIn"');
    expect(validation).toContain('"bk.search.errCheckoutOrder"');
    expect(room).toContain('role="alert"');
    expect(checkout).toContain("validateSearch: validateCheckoutSearch");
    expect(checkout).toContain('q.error === "past_dates"');
  });

  it("#8 backend public limits match the website while staff limits stay wider", () => {
    const backend = readFileSync("backend/src/routes/booking.ts", "utf8");
    expect(backend).toContain("adults: z.number().int().min(1).max(30)");
    expect(backend).toContain("children: z.number().int().min(0).max(10)");
    expect(backend).toContain("value.adults + value.children > 30");
    expect(backend).toContain("adults: z.number().int().min(1).max(60)");
    expect(backend).toContain("children: z.number().int().min(0).max(60)");
  });
});

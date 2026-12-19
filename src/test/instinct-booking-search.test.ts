import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  averageNightlyMinor,
  isPublicBookableCategory,
  isPublicBookablePlan,
  isTestMarkedName,
} from "@/lib/booking/public-search";
import { bookingCount, formatMinor } from "@/lib/booking/copy";
import { loadBookingCopy } from "@/lib/booking/copy-loader";
import { validateBookSearch } from "@/routes/book";
import { validateCheckoutSearch } from "@/routes/book.checkout";
import { addCalendarDays, quote, todayISO } from "@/lib/booking/engine";
import type { RatePlan, RoomCategory } from "@/lib/booking/types";
import type { L7 } from "@/lib/booking/types";

const name = (en: string, ar = ""): L7 =>
  ({ en, ar, fr: "", de: "", it: "", es: "", ru: "" }) as L7;

describe("Instinct batch 1: booking search and pricing", () => {
  beforeAll(async () => {
    await loadBookingCopy("ar");
  });
  it("#2 hides test/sample inventory from visitors only", () => {
    expect(isTestMarkedName(name("Test room"))).toBe(true);
    expect(isTestMarkedName(name("Flexible (sample)"))).toBe(true);
    expect(isTestMarkedName(name("x"))).toBe(true);
    expect(isTestMarkedName(name("", "غرفة تجريبية"))).toBe(true);
    // Whole-word only: real names containing the letters stay public.
    expect(isTestMarkedName(name("Latest suite"))).toBe(false);
    expect(isTestMarkedName(name("Double room"))).toBe(false);
    expect(isPublicBookableCategory({ active: true, sample: true, name: name("Double") })).toBe(
      false,
    );
    expect(isPublicBookableCategory({ active: true, name: name("Double") })).toBe(true);
    expect(isPublicBookablePlan({ active: true, name: name("Test rate") })).toBe(false);
    expect(isPublicBookablePlan({ active: true, name: name("Flexible") })).toBe(true);
  });

  it("#1 per-night figure reconciles with subtotal and total", () => {
    const price = { subtotalMinor: 30000, taxMinor: 3000, feesMinor: 500, totalMinor: 33500 };
    const nightly = averageNightlyMinor(price, 3, 2);
    expect(nightly).toBe(5000);
    expect(nightly * 3 * 2).toBe(price.subtotalMinor);
    expect(price.subtotalMinor + price.taxMinor + price.feesMinor).toBe(price.totalMinor);
    expect(averageNightlyMinor(price, 0, 1)).toBe(0);
  });

  it("#13/#46/#58 plural forms for nights, rooms and guests", () => {
    expect(bookingCount("en", 1, "bk.results.nights")).toBe("1 night");
    expect(bookingCount("en", 2, "bk.results.nights")).toBe("2 nights");
    expect(bookingCount("en", 1, "bk.search.rooms")).toBe("1 room");
    expect(bookingCount("en", 2, "bk.search.rooms")).toBe("2 rooms");
    expect(bookingCount("en", 1, "bk.search.guests")).toBe("1 Guest");
    expect(bookingCount("ar", 1, "bk.results.nights")).toContain("ليلة");
    expect(bookingCount("ar", 2, "bk.results.nights")).toContain("ليلتان");
    expect(bookingCount("ar", 3, "bk.results.nights")).toContain("ليالٍ");
    expect(bookingCount("ar", 11, "bk.results.nights")).toContain("ليلة");
    expect(bookingCount("ar", 2, "bk.search.rooms")).toContain("غرفتان");
    expect(bookingCount("ar", 3, "bk.search.rooms")).toContain("غرف");
  });

  it("#67 Arabic price is one stable USD form, never EGP", () => {
    expect(formatMinor(228, "ar")).toBe("2.28 دولار أمريكي");
    expect(formatMinor(228, "ar", "EGP")).toBe("2.28 دولار أمريكي");
    expect(formatMinor(228, "en", "EGP")).toContain("$");
  });

  it("#8 booking link rejects impossible dates and out-of-range counts", () => {
    expect(
      validateBookSearch({ checkIn: "2026-02-31", checkOut: "2026-03-01", adults: 999 }),
    ).toEqual({ checkOut: "2026-03-01", invalidLink: "dates" });
    expect(validateBookSearch({ checkIn: "2027-01-10", checkOut: "2027-01-09" })).toEqual({
      checkIn: "2027-01-10",
      checkOut: "2027-01-09",
    });
    expect(
      validateCheckoutSearch({
        categoryId: "double",
        ratePlanId: "flex",
        checkIn: "2026-02-31",
        checkOut: "2027-01-09",
        adults: 999,
        children: -1,
        rooms: 99,
      }),
    ).toEqual({
        categoryId: "double",
        ratePlanId: "flex",
        checkOut: "2027-01-09",
        invalidLink: "dates",
      });
  });

  it("#12/#14/#15/#16/#44/#62 search page structure guards", () => {
    const book = readFileSync("src/routes/book.index.tsx", "utf8");
    // Filters render only once results exist, with a clear default.
    expect(book).toContain("results.length > 0 || catFilter");
    expect(book).toContain('bc("bk.results.allCategories")');
    expect(book).not.toContain('bc("bk.results.category")}: —');
    // Max price has a visible label and a wide field, not a truncated placeholder.
    expect(book).toContain("sm:w-48 sm:min-w-40");
    expect(book).toContain("w-full min-w-0 max-w-full sm:w-48 sm:min-w-40");
    expect(book).not.toContain('placeholder={bc("bk.results.maxPrice")');
    // One clear CTA per card; the calendar toggle keeps its own label.
    expect(book).toContain('bc("bk.results.viewRoom")');
    expect(book.match(/bk\.results\.seeAvailability/g)).toHaveLength(1);
    // Invalid link dates show an error and guidance instead of a blank area.
    expect(book).toContain("searched && !valid");
    expect(book).toContain('bc("bk.results.emptyPrompt")');
    // Test data is filtered on the public page; no sample badge for visitors.
    expect(book).toContain("isPublicBookableCategory");
    expect(book).not.toContain("cat.sample");
    // USD only note stays; no EGP display is added.
    expect(book).toContain('bc("common.money.devNote")');
    expect(book).not.toContain("EGP");
  });

  it("#1 both pages render the one shared PriceSummary from the same quote", () => {
    const book = readFileSync("src/routes/book.index.tsx", "utf8");
    const room = readFileSync("src/routes/book.room.$categoryId.tsx", "utf8");
    const summary = readFileSync("src/components/booking/PriceSummary.tsx", "utf8");
    // Search shows the cheapest plan ("from"); the room page lists plans
    // cheapest-first so its first total is that same "from" total.
    expect(book).toContain("<PriceSummary");
    expect(book).toContain("price={cheapest.price}");
    expect(book).toContain("rooms={f.rooms}");
    expect(room).toContain("<PriceSummary");
    expect(room).toContain("price={p}");
    expect(room).toContain("rooms={rooms}");
    expect(room).toContain(".sort((a, b) => a.price.totalMinor - b.price.totalMinor)");
    expect(room).not.toContain("price(plan.nightlyRateMinor)");
    expect(room).toContain("isPublicBookableCategory");
    // Neither page hand-rolls its own nightly/total block any more.
    expect(book).not.toContain("bk.results.perNight");
    expect(room).not.toContain("bk.results.perNight");
    // Nightly is labelled the pre-tax average it is, never a bare rate.
    expect(summary).toContain("averageNightlyMinor(p, nights, rooms)");
    expect(summary).toContain('bc("bk.results.avgPerNightPreTax")');
    // Subtotal and taxes always show (even at zero tax, as on checkout);
    // fees show when charged; the total is captioned with nights AND
    // rooms so a per-room nightly is never read against a multi-room total.
    expect(summary).toContain('bc("bk.review.subtotal")');
    expect(summary).toContain("price(p.taxMinor)");
    expect(summary).not.toContain("taxMinor > 0");
    expect(summary).toContain("p.feesMinor > 0");
    expect(summary).toContain('bookingCount(lang, nights, "bk.results.nights")');
    expect(summary).toContain('bookingCount(lang, rooms, "bk.search.rooms")');
    expect(summary).toContain("price(p.totalMinor)");
    // The average-before-taxes label exists in every booking language.
    for (const lang of ["ar", "de", "en", "es", "fr", "it", "ru"]) {
      const dict = readFileSync(`src/lib/booking/copy-dicts/${lang}.ts`, "utf8");
      expect(dict).toContain('"bk.results.avgPerNightPreTax"');
    }
  });

  it("#1 quote math: seasonal + partial discount + tax + fees, 2 rooms", () => {
    const checkIn = addCalendarDays(todayISO(), 30);
    const category: RoomCategory = {
      id: "cat-1",
      name: name("Double"),
      description: name(""),
      maxOccupancy: 2,
      beds: "",
      amenities: [],
      photos: [],
      discountPercent: 10,
      discountStartDate: checkIn,
      discountEndDate: checkIn,
      active: true,
    };
    const ratePlan: RatePlan = {
      id: "plan-1",
      categoryId: "cat-1",
      name: name("Flexible"),
      nightlyRateMinor: 10000,
      cancellation: "flexible",
      payment: "pay_at_property",
      depositPercent: 0,
      active: true,
      seasonalRates: [
        {
          start: addCalendarDays(checkIn, 1),
          end: addCalendarDays(checkIn, 2),
          nightlyRateMinor: 20000,
        },
      ],
    };
    const q = quote({
      category,
      ratePlan,
      checkIn,
      checkOut: addCalendarDays(checkIn, 3),
      rooms: 2,
      adults: 2,
      children: 0,
      taxPercent: 14,
      serviceFeeMinor: 500,
    });
    if (!q.ok) throw new Error(q.error);
    // Nights 9000 (discounted) + 20000 (seasonal) + 10000, x2 rooms.
    expect(q.price.subtotalMinor).toBe(78000);
    expect(q.price.originalSubtotalMinor).toBe(80000);
    expect(q.price.discountMinor).toBe(2000);
    expect(q.price.taxMinor).toBe(10920);
    expect(q.price.feesMinor).toBe(1000);
    expect(q.price.totalMinor).toBe(89920);
    expect(q.price.subtotalMinor + q.price.taxMinor + q.price.feesMinor).toBe(q.price.totalMinor);
    // Pre-tax nightly average per room; the total is for both rooms.
    expect(averageNightlyMinor(q.price, 3, 2)).toBe(13000);
    // Zero tax/fees: total is the subtotal and the tax line still shows $0.
    const free = quote({
      category: { ...category, discountPercent: 0 },
      ratePlan: { ...ratePlan, seasonalRates: [] },
      checkIn,
      checkOut: addCalendarDays(checkIn, 3),
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    });
    if (!free.ok) throw new Error(free.error);
    expect(free.price.taxMinor).toBe(0);
    expect(free.price.totalMinor).toBe(free.price.subtotalMinor);
    // Rounded average need not multiply back; the exact subtotal beside
    // it is authoritative, which is why the label says "average".
    expect(averageNightlyMinor({ subtotalMinor: 10000 }, 3, 1)).toBe(3333);
  });
});

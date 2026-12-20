import { describe, expect, it } from "vitest";
import {
  bookingText,
  calendarText,
  currencyText,
  isBookingCopyLoaded,
  loadBookingCopy,
} from "@/lib/booking/copy-loader";
import { loadCalendarLocale } from "@/lib/booking/calendar-copy";
import * as ar from "@/lib/booking/copy-dicts/ar";
import * as de from "@/lib/booking/copy-dicts/de";
import * as en from "@/lib/booking/copy-dicts/en";
import * as es from "@/lib/booking/copy-dicts/es";
import * as fr from "@/lib/booking/copy-dicts/fr";
import * as it_ from "@/lib/booking/copy-dicts/it";
import * as ru from "@/lib/booking/copy-dicts/ru";

const LOCALES = [
  ["ar", ar],
  ["fr", fr],
  ["de", de],
  ["it", it_],
  ["es", es],
  ["ru", ru],
] as const;

describe("per-locale booking, calendar and currency copy", () => {
  it("every locale carries exactly the English keys, non-empty", () => {
    for (const kind of ["dict", "calendarCopy", "currencyCopy"] as const) {
      const englishKeys = Object.keys(en[kind]).sort();
      expect(englishKeys.length).toBeGreaterThan(0);
      for (const [lang, data] of LOCALES) {
        expect(Object.keys(data[kind]).sort(), `${lang} ${kind}`).toEqual(englishKeys);
        expect(
          Object.values(data[kind]).every((value) => value.trim().length > 0),
          `${lang} ${kind}`,
        ).toBe(true);
      }
    }
    expect(Object.keys(en.dict).length).toBe(289);
  });

  it("lazy loader resolves, is idempotent, and serves localized copy", async () => {
    await loadBookingCopy("ar");
    await loadBookingCopy("ar");
    await loadBookingCopy("en");
    expect(isBookingCopyLoaded("ar")).toBe(true);
    expect(bookingText("ar", "bk.search.title")).toBe(ar.dict["bk.search.title"]);
    expect(bookingText("ar", "bk.search.title")).not.toBe(en.dict["bk.search.title"]);
    expect(calendarText("ar", "title")).toBe(ar.calendarCopy["title"]);
    expect(currencyText("ar", "choose")).toBe(ar.currencyCopy["choose"]);
    expect(bookingText("en", "bk.search.title")).toBe(en.dict["bk.search.title"]);
  });

  it("DayPicker calendar locales load on demand with translated aria labels", async () => {
    const arabic = await loadCalendarLocale("ar");
    expect(arabic.code).toBe("ar");
    expect(arabic.labels?.labelNext).toBe("اذهب إلى الشهر التالي");
    expect(arabic.labels?.labelPrevious).toBe("اذهب إلى الشهر السابق");
    const again = await loadCalendarLocale("ar");
    expect(again).toBe(arabic);
    const english = await loadCalendarLocale("en");
    expect(english.code).toBe("en-US");
  });
});

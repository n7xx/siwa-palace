import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addCalendarDays, firstLoadStay, todayISO } from "@/lib/booking/engine";
import { bookingCopy } from "@/lib/booking/copy";
import { bookingText, loadBookingCopy } from "@/lib/booking/copy-loader";
import * as ar from "@/lib/booking/copy-dicts/ar";
import * as de from "@/lib/booking/copy-dicts/de";
import * as en from "@/lib/booking/copy-dicts/en";
import * as es from "@/lib/booking/copy-dicts/es";
import * as fr from "@/lib/booking/copy-dicts/fr";
import * as it_ from "@/lib/booking/copy-dicts/it";
import * as ru from "@/lib/booking/copy-dicts/ru";
import { seedBookingData } from "./fixtures/booking-fixture";

describe("checkout labels, summary, account gate and default dates", () => {
  it("labels full payment as full in the summary, never as a deposit percent", () => {
    const source = readFileSync("src/routes/book.checkout.tsx", "utf8");
    expect(source).toContain('bc("bk.review.dueNowFull")');
    expect(source).toContain('effectivePaymentChoice === "deposit"');
    expect(source).toContain('bc("bk.payChoice.full")');
    expect(source).toContain("displayPrice(price.balanceMinor)");
    expect(source).toContain("depositPercent < 100");
  });

  it("keeps every checkout label non-blank in all seven base dictionaries", async () => {
    // Regression: bk.account/bk.payChoice/bk.exactRoom were appended to
    // currencyCopy, which bc()/bookingText never read, so the account
    // gate and deposit/full labels rendered blank on staging even though
    // the strings existed in the files. Assert through the real lookup
    // and the real dict bucket, not by grepping file text.
    const keys = [
      "bk.account.title",
      "bk.account.body",
      "bk.account.signIn",
      "bk.account.create",
      "bk.account.verifyTitle",
      "bk.account.verifyBody",
      "bk.payChoice.title",
      "bk.payChoice.deposit",
      "bk.payChoice.full",
      "bk.payChoice.depositNote",
      "bk.payChoice.fullNote",
      "bk.exactRoom.note",
      "bk.exactRoom.label",
      "bk.review.deposit",
      "bk.review.dueNowFull",
      "bk.review.balance",
    ];
    const locales = { ar, de, en, es, fr, it: it_, ru } as const;
    for (const [lang, data] of Object.entries(locales)) {
      await loadBookingCopy(lang as keyof typeof locales);
      for (const key of keys) {
        expect(data.dict[key]?.trim(), `${lang} dict ${key}`).toBeTruthy();
        expect(data.currencyCopy[key], `${lang} currencyCopy ${key}`).toBeUndefined();
        expect(bookingText(lang as keyof typeof locales, key).trim(), `${lang} ${key}`).toBe(
          data.dict[key],
        );
        expect(bookingCopy(lang as keyof typeof locales, key).trim(), `${lang} bc ${key}`).toBe(
          data.dict[key],
        );
      }
    }
    // Extra languages translate from the English source; a blank English
    // source was what made every extra language blank too.
    for (const key of keys) {
      expect(bookingCopy("ja", key).trim(), `ja fallback ${key}`).toBeTruthy();
      expect(bookingCopy("nl", key).trim(), `nl fallback ${key}`).toBeTruthy();
    }
  });

  it("does not render the details form until a verified account exists", () => {
    const source = readFileSync("src/routes/book.checkout.tsx", "utf8");
    expect(source).toContain("const accountReady = !!user && user.emailVerified");
    expect(source).toContain("!accountReady ? null");
    expect(source).toContain('id="checkout-account-gate"');
    expect(source).toContain("[&_a]:min-w-36");
  });

  it("does not jump default dates a year ahead when near dates are blocked", () => {
    const data = seedBookingData();
    const start = todayISO();
    data.blocks = data.rooms.map((room) => ({
      id: room.id,
      roomId: room.id,
      start,
      end: addCalendarDays(start, 90),
      reason: "Closed",
    }));
    expect(firstLoadStay(data)).toEqual({ checkIn: start, checkOut: addCalendarDays(start, 1) });
  });
});

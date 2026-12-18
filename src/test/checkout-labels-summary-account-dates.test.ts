import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addCalendarDays, firstLoadStay, todayISO } from "@/lib/booking/engine";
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

  it("keeps every checkout label non-blank in all seven base dictionaries", () => {
    const keys = [
      "bk.account.title",
      "bk.account.signIn",
      "bk.account.create",
      "bk.payChoice.title",
      "bk.payChoice.deposit",
      "bk.payChoice.full",
      "bk.review.deposit",
      "bk.review.dueNowFull",
      "bk.review.balance",
    ];
    for (const lang of ["ar", "de", "en", "es", "fr", "it", "ru"]) {
      const dict = readFileSync(`src/lib/booking/copy-dicts/${lang}.ts`, "utf8");
      for (const key of keys) {
        const match = dict.match(new RegExp(`"${key.replaceAll(".", "\\.")}":\\s*"([^"]+)"`));
        expect(match?.[1]?.trim(), `${lang} ${key}`).toBeTruthy();
      }
    }
  });

  it("disables the guest form until a verified account exists", () => {
    const source = readFileSync("src/routes/book.checkout.tsx", "utf8");
    expect(source).toContain("disabled={authLoading || !user || !user.emailVerified}");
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

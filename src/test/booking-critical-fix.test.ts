import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { quote } from "@/lib/booking/engine";
import type { RatePlan, RoomCategory } from "@/lib/booking/types";

const category: RoomCategory = {
  id: "cat",
  name: {
    en: "Double",
    ar: "مزدوجة",
    fr: "Double",
    de: "Doppel",
    it: "Doppia",
    es: "Doble",
    ru: "Двухместный",
  },
  description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  maxOccupancy: 2,
  beds: "Queen",
  amenities: [],
  photos: [],
  depositPercent: 25,
  active: true,
};
const plan: RatePlan = {
  id: "plan",
  categoryId: "cat",
  name: {
    en: "Flex",
    ar: "مرن",
    fr: "Flexible",
    de: "Flexibel",
    it: "Flessibile",
    es: "Flexible",
    ru: "Гибкий",
  },
  nightlyRateMinor: 10000,
  cancellation: "flexible",
  payment: "pay_at_property",
  depositPercent: 0,
  active: true,
};
const stay = {
  category,
  ratePlan: plan,
  checkIn: "2027-01-10",
  checkOut: "2027-01-12",
  rooms: 1,
  adults: 2,
  children: 0,
  taxPercent: 0,
  serviceFeeMinor: 0,
};

describe("critical booking choices", () => {
  it("prices deposit choice at the room percentage", () => {
    const result = quote({ ...stay, paymentChoice: "deposit" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.price.totalMinor).toBe(20000);
      expect(result.price.depositMinor).toBe(5000);
      expect(result.price.balanceMinor).toBe(15000);
    }
  });

  it("prices full choice as everything due now", () => {
    const result = quote({ ...stay, paymentChoice: "full" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.price.depositMinor).toBe(20000);
      expect(result.price.balanceMinor).toBe(0);
    }
  });

  it("checkout gates booking on a verified account and offers both choices", () => {
    const source = readFileSync("src/routes/book.checkout.tsx", "utf8");
    expect(source).toContain("!user || !user.emailVerified");
    expect(source).toContain('bc("bk.account.title")');
    expect(source).toContain('bc("bk.payChoice.deposit")');
    expect(source).toContain('bc("bk.payChoice.full")');
    expect(source).toContain("paymentChoice: effectivePaymentChoice");
    expect(source).toContain("readOnly={!!user}");
  });

  it("admin reservation detail cannot assign or unassign exact rooms", () => {
    const source = readFileSync("src/routes/_authenticated/admin.reservations.tsx", "utf8");
    expect(source).not.toContain("adm.res.assign");
    expect(source).not.toContain("adm.res.unassign");
    expect(source).toContain("res.roomLabels");
  });
});

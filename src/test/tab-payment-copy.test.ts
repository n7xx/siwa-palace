import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { EXTRA_LANGUAGES } from "@/lib/locales";
import { reservationData } from "@/lib/tuple-copy/en-reservation";

const oldCopy =
  "Online payment is not available yet. Any amount due is paid at the property or as arranged with the hotel.";

describe("Tab Semi Auto payment copy", () => {
  it("explains the exact next steps in English", () => {
    expect(reservationData.paymentNote).toContain("awaiting payment");
    expect(reservationData.paymentNote).toContain("secure Tab payment link");
    expect(reservationData.paymentNote).toContain("My Reservations");
    expect(reservationData.paymentNote).toContain("verify the payment in Tab");
    expect(reservationData.paymentNote).not.toContain(oldCopy);
  });

  it("has a Tab payment translation and no old copy in every extra language", () => {
    for (const { code } of EXTRA_LANGUAGES) {
      const dict = JSON.parse(readFileSync(`src/lib/locales/${code}.json`, "utf8")) as Record<
        string,
        string
      >;
      expect(dict[oldCopy], code).toBeUndefined();
      expect(dict[reservationData.paymentNote], code).toContain("Tab");
    }
  });
});

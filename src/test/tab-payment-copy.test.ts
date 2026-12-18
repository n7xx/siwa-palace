import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { EXTRA_LANGUAGES } from "@/lib/locales";
import { reservationData } from "@/lib/tuple-copy/en-reservation";

const oldCopy =
  "Online payment is not available yet. Any amount due is paid at the property or as arranged with the hotel.";

describe("Tab Semi Auto payment copy", () => {
  it("explains the exact next steps in English", () => {
    expect(reservationData.paymentNote).toContain("Awaiting payment");
    expect(reservationData.paymentNote).toContain("Tab link sent by the hotel");
    expect(reservationData.paymentNote).not.toContain("My Reservations");
    expect(reservationData.paymentNote).toContain("verifying the payment");
    expect(reservationData.paymentNote).not.toContain(oldCopy);
    expect(reservationData.paymentNote).toContain("within less than 30 minutes");
    expect(reservationData.receivedNote).toContain("within less than 30 minutes");
  });

  it("promises a reply within less than 30 minutes in the hand-written languages", () => {
    for (const code of ["ar", "fr", "de", "it", "es", "ru"]) {
      const tuple = readFileSync(`src/lib/tuple-copy/${code}.ts`, "utf8");
      const notes = tuple.match(/\n\x20{2}(?:receivedNote|paymentNote):[\s\S]*?",/g) ?? [];
      expect(notes, code).toHaveLength(2);
      for (const note of notes) expect(note, code).toContain("30");
    }
  });

  it("has a Tab payment translation and no old copy in every extra language", () => {
    for (const { code } of EXTRA_LANGUAGES) {
      const dict = JSON.parse(readFileSync(`src/lib/locales/${code}.json`, "utf8")) as Record<
        string,
        string
      >;
      expect(dict[oldCopy], code).toBeUndefined();
      expect(dict[reservationData.paymentNote], code).toContain("Tab");
      expect(dict[reservationData.paymentNote], code).toContain("30");
      expect(dict[reservationData.receivedNote], code).toContain("30");
    }
  });
});

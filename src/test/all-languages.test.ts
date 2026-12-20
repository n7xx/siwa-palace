import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ALL_LANGUAGES, pick } from "@/lib/i18n";
import { EXTRA_LANGUAGES } from "@/lib/locales";
import { interfaceText } from "@/lib/interface-copy";
import { guestCopy } from "@/lib/guest-copy";

describe("Booking-style language list", () => {
  it("offers 43 languages", () => {
    expect(ALL_LANGUAGES).toHaveLength(43);
    expect(new Set(ALL_LANGUAGES.map((l) => l.code)).size).toBe(43);
  });
  it("lays out Arabic right-to-left", () => {
    expect(ALL_LANGUAGES.find((l) => l.code === "ar")).toMatchObject({
      dir: "rtl",
      flag: "eg",
      label: "العربية (مصر)",
    });
  });
  it("has a translation file covering shared labels for every extra language", () => {
    for (const { code } of EXTRA_LANGUAGES) {
      const dict = JSON.parse(readFileSync(`src/lib/locales/${code}.json`, "utf8")) as Record<
        string,
        string
      >;
      for (const english of Object.values(interfaceText))
        expect(dict[english], `${code}: ${english}`).toBeTruthy();
      for (const english of Object.values(guestCopy))
        expect(dict[english], `${code}: ${english}`).toBeTruthy();
    }
  });
  it("never shows English owner content in an extra language", () => {
    expect(pick({ en: "Owner text" }, "ja")).toBe("");
  });
});

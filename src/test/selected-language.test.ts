import { describe, expect, it } from "vitest";
import { LANGUAGES, loadBaseLang, pick } from "@/lib/i18n";
import { interfaceCopy, interfaceText } from "@/lib/interface-copy";
import { bookingCopy } from "@/lib/booking/copy";
import { copyFor } from "@/lib/site-copy";

describe("Selected-language consistency", () => {
  it("provides every shared interface label in all seven languages", async () => {
    for (const text of Object.values(interfaceText)) expect(text.trim()).not.toBe("");
    for (const { code } of LANGUAGES) await loadBaseLang(code);
    for (const { code } of LANGUAGES) {
      expect(interfaceCopy(code, "Pay")).toBeTruthy();
      expect(bookingCopy(code, "bk.pay.title")).toBeTruthy();
      expect(copyFor(code, "contact.title")).toBeTruthy();
    }
  });
  it("does not replace missing owner translations with English", async () => {
    await loadBaseLang("ar");
    expect(pick({ en: "English-only owner text" }, "ar")).toBe("");
    expect(pick({ en: "English-only owner text" }, "fr")).toBe("");
    expect(pick({ fr: " Bonjour " }, "fr")).toBe("Bonjour");
    expect(bookingCopy("ru", "unknown.key")).toBe("");
    expect(interfaceCopy("ar", "unknown.key")).toBe("الترجمة مش متاحة");
  });
});

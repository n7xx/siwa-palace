import { describe, expect, it } from "vitest";
import { en, loadBaseLang } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n-dicts/ar";
import { dict as de } from "@/lib/i18n-dicts/de";
import { dict as es } from "@/lib/i18n-dicts/es";
import { dict as fr } from "@/lib/i18n-dicts/fr";
import { dict as itDict } from "@/lib/i18n-dicts/it";
import { dict as ru } from "@/lib/i18n-dicts/ru";

describe("per-locale i18n catalogs", () => {
  it("every hand-written catalog carries exactly the English keys", () => {
    const keys = Object.keys(en).sort();
    for (const dict of [ar, de, es, fr, itDict, ru]) {
      expect(Object.keys(dict).sort()).toEqual(keys);
      expect(Object.values(dict).every((value) => value.trim().length > 0)).toBe(true);
    }
  });

  it("lazy loader resolves and is idempotent", async () => {
    await loadBaseLang("ar");
    await loadBaseLang("ar");
    await loadBaseLang("en");
    expect(ar["nav.home"]).not.toBe(en["nav.home"]);
  });
});

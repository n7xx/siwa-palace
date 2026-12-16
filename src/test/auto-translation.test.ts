import { describe, expect, it } from "vitest";
import {
  ALL_SITE_LANGS,
  mergeTranslations,
  missingSiteLangs,
  translationTargets,
} from "@/lib/translation-rules";
import { pick } from "@/lib/i18n";

describe("automatic translation of dashboard text", () => {
  it("covers all 43 website languages", () => {
    expect(ALL_SITE_LANGS).toHaveLength(43);
  });
  it("writing in one language sends every other language for translation", () => {
    const targets = translationTargets({ ar: "غرفة مزدوجة" }, "ar", false);
    expect(targets).toHaveLength(42);
    expect(targets).not.toContain("ar");
  });
  it("filling never replaces a translation the owner already wrote", () => {
    const targets = translationTargets(
      { ar: "غرفة مزدوجة", en: "Double room (garden)" },
      "ar",
      false,
    );
    expect(targets).not.toContain("en");
    expect(targets).toHaveLength(41);
  });
  it("the translate button re-translates every other language", () => {
    expect(translationTargets({ ar: "غرفة", en: "Old" }, "ar", true)).toContain("en");
  });
  it("nothing is translated from an empty box", () => {
    expect(translationTargets({ ar: "  " }, "ar", false)).toEqual([]);
  });
  it("only requested, non-empty answers are merged", () => {
    const merged = mergeTranslations(
      { ar: "غرفة", en: "Mine" },
      { fi: "Huone", ja: "", en: "Other" },
      ["fi", "ja"],
    );
    expect(merged).toEqual({ ar: "غرفة", en: "Mine", fi: "Huone" });
    expect(missingSiteLangs(merged)).toContain("ja");
  });
  it("the website shows owner text in an extra language once it is translated", () => {
    expect(pick({ en: "Room", fi: "Huone" } as Record<string, string>, "fi")).toBe("Huone");
  });
});

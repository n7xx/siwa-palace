import { describe, expect, it } from "vitest";
import { interfaceCopy } from "@/lib/interface-copy";
import { copyFor } from "@/lib/site-copy";
import { loadTupleCopy } from "@/lib/tuple-copy";
import { interfaceData as arInterface, siteData as arSite } from "@/lib/tuple-copy/ar";
import { interfaceData as deInterface, siteData as deSite } from "@/lib/tuple-copy/de";
import { interfaceData as enInterface, siteData as enSite } from "@/lib/tuple-copy/en";
import { interfaceData as esInterface, siteData as esSite } from "@/lib/tuple-copy/es";
import { interfaceData as frInterface, siteData as frSite } from "@/lib/tuple-copy/fr";
import { interfaceData as itInterface, siteData as itSite } from "@/lib/tuple-copy/it";
import { interfaceData as ruInterface, siteData as ruSite } from "@/lib/tuple-copy/ru";

const LOCALES = [
  ["ar", arInterface, arSite],
  ["fr", frInterface, frSite],
  ["de", deInterface, deSite],
  ["it", itInterface, itSite],
  ["es", esInterface, esSite],
  ["ru", ruInterface, ruSite],
] as const;

describe("per-locale tuple copy", () => {
  it("every locale carries exactly the English interface and site keys, non-empty", () => {
    const interfaceKeys = Object.keys(enInterface).sort();
    const siteKeys = Object.keys(enSite).sort();
    expect(interfaceKeys.length).toBeGreaterThan(100);
    expect(siteKeys.length).toBeGreaterThan(200);
    for (const [lang, iface, site] of LOCALES) {
      expect(Object.keys(iface).sort(), lang).toEqual(interfaceKeys);
      expect(Object.keys(site).sort(), lang).toEqual(siteKeys);
      expect(
        Object.values(iface).every((value) => value.trim().length > 0),
        lang,
      ).toBe(true);
      expect(
        Object.values(site).every((value) => value.trim().length > 0),
        lang,
      ).toBe(true);
    }
  });

  it("lazy loader resolves, is idempotent, and serves localized copy", async () => {
    await loadTupleCopy("ar");
    await loadTupleCopy("ar");
    await loadTupleCopy("en");
    expect(interfaceCopy("ar", "Save")).toBe(arInterface["Save"]);
    expect(interfaceCopy("ar", "Save")).not.toBe(enInterface["Save"]);
    expect(copyFor("ar", "footer.plan")).toBe(arSite["footer.plan"]);
    expect(copyFor("en", "footer.plan")).toBe(enSite["footer.plan"]);
  });
});

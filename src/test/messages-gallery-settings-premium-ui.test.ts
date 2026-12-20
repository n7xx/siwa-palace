import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const messages = readFileSync("src/routes/_authenticated/admin.messages.tsx", "utf8");
const gallery = readFileSync("src/routes/_authenticated/admin.gallery.tsx", "utf8");
const settings = readFileSync("src/routes/_authenticated/admin.settings.tsx", "utf8");

describe("messages, gallery and settings premium UI", () => {
  it("gives messages a premium header, status chips and segmented filters", () => {
    expect(messages).toContain("rounded-[1.75rem]");
    expect(messages).toContain("from-copper/20");
    expect(messages).toContain("statusChipStyle");
    expect(messages).toContain("#fef3c7");
    expect(messages).toContain("rounded-full border border-border/80 bg-secondary/50");
    expect(messages).toContain("hover:-translate-y-px");
  });

  it("gives gallery premium category and item cards with visibility chips", () => {
    expect(gallery).toContain("rounded-[1.75rem]");
    expect(gallery).toContain("md:grid-cols-2 xl:grid-cols-3");
    expect(gallery).toContain("bg-gradient-to-r from-primary via-copper to-primary");
    expect(gallery).toContain("EyeOff");
    expect(gallery).toContain("hover:-translate-y-0.5");
  });

  it("gives settings premium panels, deposit chips and a sticky save bar", () => {
    expect(settings).toContain("rounded-[1.75rem]");
    expect(settings).toContain('t("admin.unsavedChanges")');
    expect(settings).toContain('t("admin.taxAndTimes")');
    expect(settings).toContain("sticky bottom-3");
    expect(settings).toContain("pb-32");
    expect(settings).toContain("#dcfce7");
  });

  it("keeps the new settings copy in all seven dictionaries", () => {
    for (const lang of ["en", "ar", "de", "es", "fr", "it", "ru"]) {
      const dict = readFileSync(`src/lib/i18n-dicts/${lang}.ts`, "utf8");
      expect(dict).toContain('"admin.unsavedChanges"');
      expect(dict).toContain('"admin.taxAndTimes"');
    }
  });
});

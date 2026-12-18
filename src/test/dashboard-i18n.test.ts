import { beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { ALL_LANGUAGES } from "@/lib/i18n";
import {
  EXTRA_LANGUAGES,
  formatCount,
  formatDateTime,
  formatNumber,
  loadExtraLang,
  localize,
  pluralCategory,
  selectPlural,
  tx,
} from "@/lib/locales";
import { dashboardCopyFor, dashboardCount, type DashboardKey } from "@/lib/dashboard-copy";
import { dashboardData } from "@/lib/tuple-copy/en-dashboard";
import "@/lib/ops-copy";
import { opsData } from "@/lib/tuple-copy/en-ops";
import { loadAllTupleCopy, tupleCopyFor } from "@/lib/tuple-copy";
import { interfaceCopy } from "@/lib/interface-copy";
import { bookingCount } from "@/lib/booking/copy";
import { loadBookingCopy } from "@/lib/booking/copy-loader";
import { loadFlagUrl } from "@/lib/flag-assets";
import * as ar from "@/lib/tuple-copy/ar";
import * as de from "@/lib/tuple-copy/de";
import * as es from "@/lib/tuple-copy/es";
import * as fr from "@/lib/tuple-copy/fr";
import * as it_ from "@/lib/tuple-copy/it";
import * as ru from "@/lib/tuple-copy/ru";

const BASE = { ar, de, es, fr, it: it_, ru } as const;
const DELETE_KEYS = [
  "deleteUser",
  "passwordConfirm",
  "cancel",
  "deleteUserWarning",
  "deleteUserTypeEmail",
  "userDeleted",
] as const;

beforeAll(async () => {
  await loadAllTupleCopy();
  await Promise.all(EXTRA_LANGUAGES.map((l) => loadExtraLang(l.code)));
  await Promise.all((["ar", "fr", "de", "it", "es", "ru"] as const).map((l) => loadBookingCopy(l)));
});

describe("dashboard i18n fallback", () => {
  it("extra languages fall back to English instead of blank", () => {
    // These dashboard strings are absent from the extra locale JSONs.
    expect(tx("ja", "Delete user")).toBe("Delete user");
    expect(tx("ja", "Refreshing every 30 s")).toBe("Refreshing every 30 s");
    expect(localize("ja", (base) => (base === "en" ? "Delete user" : ""))).toBe("Delete user");
    expect(tx("ja", "")).toBe("");
  });

  it("base languages fall back to English when copy is blank or missing", () => {
    expect(localize("ar", (base) => (base === "en" ? "Save" : ""))).toBe("Save");
    expect(localize("ar", (base) => (base === "en" ? "Save" : "حفظ"))).toBe("حفظ");
    expect(interfaceCopy("ar", "No such interface key")).toBe("No such interface key");
  });

  it("every dashboard and ops key renders non-empty in all 43 site languages", () => {
    const dashboardKeys = Object.keys(dashboardData) as DashboardKey[];
    const opsKeys = Object.keys(opsData);
    for (const { code } of ALL_LANGUAGES) {
      for (const key of dashboardKeys) {
        expect(dashboardCopyFor(code, key).trim(), `${code} dashboard.${key}`).not.toBe("");
      }
      for (const key of opsKeys) {
        const text = localize(code, (base) => tupleCopyFor(base, "opsData", key));
        expect(text.trim(), `${code} ops.${key}`).not.toBe("");
      }
    }
  });

  it("delete-user copy is translated in the six hand-written languages", () => {
    for (const [lang, data] of Object.entries(BASE)) {
      for (const key of DELETE_KEYS) {
        expect(data.dashboardData[key].trim(), `${lang} ${key}`).not.toBe("");
        expect(data.dashboardData[key], `${lang} ${key}`).not.toBe(dashboardData[key]);
      }
    }
  });
});

describe("dashboard flags", () => {
  it("every ALL_LANGUAGES flag code has a bundled asset that loads", async () => {
    for (const { code, flag } of ALL_LANGUAGES) {
      expect(existsSync(`src/assets/flags/${flag}.svg`), `${code} flag ${flag}`).toBe(true);
      await expect(loadFlagUrl(flag), `${code} flag ${flag}`).resolves.toBeTruthy();
    }
  });
});

describe("dashboard plurals, numbers and dates", () => {
  it("selects CLDR plural categories per language", () => {
    expect(pluralCategory("en", 1)).toBe("one");
    expect(pluralCategory("en", 2)).toBe("other");
    expect(pluralCategory("ar", 2)).toBe("two");
    expect(pluralCategory("ar", 3)).toBe("few");
    expect(pluralCategory("ru", 5)).toBe("many");
    expect(selectPlural("ru", 5, { one: "ночь", few: "ночи", other: "ночей" })).toBe("ночей");
    expect(formatCount("en", 1, { one: "night", other: "nights" })).toBe("1 night");
  });

  it("formats dashboard counts with plural forms and localized numbers", () => {
    expect(dashboardCount("en", 1, "units")).toBe("1 room");
    expect(dashboardCount("en", 3, "units")).toBe("3 rooms");
    expect(dashboardCount("ar", 2, "units")).toContain("غرفتان");
    expect(dashboardCount("ru", 5, "languagesCount")).toContain("языках");
    expect(bookingCount("en", 1, "bk.results.nights")).toBe("1 night");
    expect(bookingCount("ar", 2, "bk.results.nights")).toContain("ليلتان");
    expect(bookingCount("ru", 5, "bk.search.guests")).toContain("гостей");
    expect(formatNumber("ar", 1234)).not.toBe("1234");
    expect(formatNumber("en", 1234)).toBe("1,234");
  });

  it("formats dates with the intl locale for the site language", () => {
    const date = "2026-12-18T12:00:00Z";
    expect(formatDateTime("en", date, { dateStyle: "medium", timeZone: "UTC" })).toContain("2026");
    expect(formatDateTime("ar", date, { dateStyle: "medium", timeZone: "UTC" })).not.toBe(
      formatDateTime("en", date, { dateStyle: "medium", timeZone: "UTC" }),
    );
    expect(formatDateTime("ja", date, { dateStyle: "medium", timeZone: "UTC" }).trim()).not.toBe(
      "",
    );
  });
});

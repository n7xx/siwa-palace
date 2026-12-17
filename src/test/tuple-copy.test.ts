import { describe, expect, it } from "vitest";
import { interfaceCopy } from "@/lib/interface-copy";
import { copyFor } from "@/lib/site-copy";
import { dashboardCopyFor } from "@/lib/dashboard-copy";
import { guestCopyFor } from "@/lib/guest-copy";
import { listingCopyFor, listingRecord } from "@/lib/booking-listing-copy";
import { reservationText } from "@/lib/booking/reservation-copy";
import "@/lib/ops-copy";
import "@/lib/exchange-copy";
import { loadAllTupleCopy, loadTupleCopy, tupleCopyFor } from "@/lib/tuple-copy";
import * as ar from "@/lib/tuple-copy/ar";
import * as de from "@/lib/tuple-copy/de";
import * as enCore from "@/lib/tuple-copy/en";
import { dashboardData } from "@/lib/tuple-copy/en-dashboard";
import { guestData } from "@/lib/tuple-copy/en-guest";
import { opsData } from "@/lib/tuple-copy/en-ops";
import { exchangeData } from "@/lib/tuple-copy/en-exchange";
import { reservationData } from "@/lib/tuple-copy/en-reservation";
import { listingData } from "@/lib/tuple-copy/en-listing";
const en = {
  ...enCore,
  dashboardData,
  guestData,
  opsData,
  exchangeData,
  reservationData,
  listingData,
};
import * as es from "@/lib/tuple-copy/es";
import * as fr from "@/lib/tuple-copy/fr";
import * as it_ from "@/lib/tuple-copy/it";
import * as ru from "@/lib/tuple-copy/ru";

const KINDS = [
  "interfaceData",
  "siteData",
  "dashboardData",
  "guestData",
  "opsData",
  "exchangeData",
  "reservationData",
  "listingData",
] as const;

const LOCALES = [
  ["ar", ar],
  ["fr", fr],
  ["de", de],
  ["it", it_],
  ["es", es],
  ["ru", ru],
] as const;

describe("per-locale tuple copy", () => {
  it("every locale carries exactly the English keys for every surface, non-empty", () => {
    const counts: Record<string, number> = {};
    for (const kind of KINDS) {
      const englishKeys = Object.keys(en[kind]).sort();
      counts[kind] = englishKeys.length;
      for (const [lang, data] of LOCALES) {
        expect(Object.keys(data[kind]).sort(), `${lang} ${kind}`).toEqual(englishKeys);
        expect(
          Object.values(data[kind]).every((value) => value.trim().length > 0),
          `${lang} ${kind}`,
        ).toBe(true);
      }
    }
    expect(counts["interfaceData"]).toBeGreaterThan(100);
    expect(counts["siteData"]).toBeGreaterThan(200);
    expect(counts["dashboardData"]).toBeGreaterThan(100);
    expect(counts["guestData"]).toBeGreaterThan(50);
    expect(counts["opsData"]).toBeGreaterThan(80);
    expect(counts["exchangeData"]).toBeGreaterThan(10);
    expect(counts["reservationData"]).toBeGreaterThan(20);
    expect(counts["listingData"]).toBeGreaterThan(60);
  });

  it("lazy loader resolves, is idempotent, and serves localized copy on every surface", async () => {
    await loadTupleCopy("ar");
    await loadTupleCopy("ar");
    await loadTupleCopy("en");
    expect(interfaceCopy("ar", "Save")).toBe(ar.interfaceData["Save"]);
    expect(interfaceCopy("ar", "Save")).not.toBe(en.interfaceData["Save"]);
    expect(copyFor("ar", "footer.plan")).toBe(ar.siteData["footer.plan"]);
    expect(copyFor("en", "footer.plan")).toBe(en.siteData["footer.plan"]);
    expect(dashboardCopyFor("ar", "workspace")).toBe(ar.dashboardData.workspace);
    expect(guestCopyFor("ar", "signIn")).toBe(ar.guestData.signIn);
    expect(tupleCopyFor("ar", "opsData", "newBooking")).toBe(ar.opsData.newBooking);
    expect(tupleCopyFor("en", "opsData", "newBooking")).toBe(en.opsData.newBooking);
    expect(tupleCopyFor("en", "exchangeData", "title")).toBe(en.exchangeData.title);
    expect(tupleCopyFor("ar", "exchangeData", "title")).toBe(ar.exchangeData.title);
    expect(reservationText("ar", "submit")).toBe(ar.reservationData.submit);
    expect(listingCopyFor("ar", "overview")).toBe(ar.listingData.overview);
  });

  it("listing records hold every language once all copy has loaded", async () => {
    await loadAllTupleCopy();
    const record = listingRecord("overview");
    expect(record.en).toBe(en.listingData.overview);
    expect(record.ar).toBe(ar.listingData.overview);
    expect(record.fr).toBe(fr.listingData.overview);
    expect(record.ru).toBe(ru.listingData.overview);
    expect(Object.values(record).every((value) => value.length > 0)).toBe(true);
  });
});

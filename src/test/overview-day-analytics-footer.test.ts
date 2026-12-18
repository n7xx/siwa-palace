import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { cairoDateKey, createdPerDay, summarizeDay } from "@/lib/booking/day-analytics";
import type { Reservation } from "@/lib/booking/types";
import { dashboardCopyFor } from "@/lib/dashboard-copy";
import { copyFor } from "@/lib/site-copy";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { EXTRA_LANGUAGES } from "@/lib/locales";

beforeAll(async () => {
  await loadAllTupleCopy();
});

function reservation(partial: Partial<Reservation>): Reservation {
  return {
    id: "r1",
    reference: "SP-TEST01",
    categoryId: "c1",
    roomId: null,
    ratePlanId: "p1",
    checkIn: "2026-12-20",
    checkOut: "2026-12-21",
    nights: 1,
    rooms: 1,
    adults: 2,
    children: 0,
    guest: { name: "Synthetic Guest", email: "guest@example.invalid" },
    status: "confirmed",
    price: { totalMinor: 10000 } as Reservation["price"],
    ratePlanSnapshot: { name: {} as never, cancellation: "flexible", payment: "pay_at_property" },
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:00:00.000Z",
    notes: "",
    ...partial,
  } as Reservation;
}

describe("overview bookings by day", () => {
  it("buckets creation instants by Africa/Cairo calendar day", () => {
    // 22:30 UTC is already the next day in Cairo (UTC+2).
    expect(cairoDateKey("2026-12-18T22:30:00.000Z")).toBe("2026-12-19");
    expect(cairoDateKey("2026-12-18T10:00:00.000Z")).toBe("2026-12-18");
    expect(cairoDateKey("not-a-date")).toBeNull();
  });

  it("summarizes creations, status mix, value, arrivals and departures for any date", () => {
    const rows = [
      reservation({ id: "a", createdAt: "2026-12-18T08:00:00.000Z", rooms: 2 }),
      reservation({
        id: "b",
        createdAt: "2026-12-18T20:00:00.000Z",
        status: "cancelled",
        price: { totalMinor: 5000 } as Reservation["price"],
      }),
      reservation({ id: "c", createdAt: "2026-12-17T08:00:00.000Z", checkIn: "2026-12-18" }),
      reservation({
        id: "d",
        createdAt: "2026-12-10T08:00:00.000Z",
        checkIn: "2026-12-16",
        checkOut: "2026-12-18",
      }),
    ];
    const day = summarizeDay(rows, "2026-12-18");
    expect(day.createdCount).toBe(2);
    expect(day.activeCount).toBe(1);
    expect(day.cancelledCount).toBe(1);
    expect(day.byStatus).toEqual({ confirmed: 1, cancelled: 1 });
    expect(day.bookedValueMinor).toBe(10000);
    expect(day.roomsSold).toBe(2);
    expect(day.arrivals).toBe(1);
    expect(day.departures).toBe(1);
    expect(summarizeDay(rows, "2026-01-01").createdCount).toBe(0);
  });

  it("builds the 14 day creation series ending on the picked day", () => {
    const rows = [
      reservation({ id: "a", createdAt: "2026-12-18T08:00:00.000Z" }),
      reservation({ id: "b", createdAt: "2026-12-18T09:00:00.000Z" }),
      reservation({ id: "c", createdAt: "2026-12-05T08:00:00.000Z" }),
    ];
    const series = createdPerDay(rows, "2026-12-18", 14);
    expect(series).toHaveLength(14);
    expect(series[0]).toEqual({ date: "2026-12-05", count: 1 });
    expect(series[13]).toEqual({ date: "2026-12-18", count: 2 });
  });

  it("ships the day analytics labels in all seven dashboard languages", () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"] as const) {
      expect(dashboardCopyFor(lang, "dayAnalytics").length).toBeGreaterThan(2);
      expect(dashboardCopyFor(lang, "bookingsCreated").length).toBeGreaterThan(2);
      expect(dashboardCopyFor(lang, "noBookingsThatDay").length).toBeGreaterThan(5);
    }
    expect(dashboardCopyFor("ar", "dayAnalytics")).toContain("الحجوزات");
  });
});

describe("footer crafted with love by 4 Creative", () => {
  it("localizes the crafted-with-love phrase in all site languages", () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"] as const) {
      expect(copyFor(lang, "footer.developedBy").length).toBeGreaterThan(10);
    }
    expect(copyFor("en", "footer.developedBy")).toBe("Crafted with love and passion by");
    expect(copyFor("ar", "footer.developedBy")).toBe("صُنع بكل حب وشغف بواسطة");
    for (const { code } of EXTRA_LANGUAGES) {
      const dict = JSON.parse(readFileSync(`src/lib/locales/${code}.json`, "utf8")) as Record<
        string,
        string
      >;
      expect(dict["Crafted with love and passion by"]?.length).toBeGreaterThan(5);
    }
  });

  it("links the transparent logo to the 4 Creative Facebook page without a Facebook icon", () => {
    const chrome = readFileSync("src/components/SiteChrome.tsx", "utf8");
    expect(chrome).toContain("https://www.facebook.com/4crevtive");
    expect(chrome).toContain('alt="4 Creative"');
    expect(chrome).toContain("4-creative-logo.webp");
    const credit = chrome.slice(chrome.indexOf("https://www.facebook.com/4crevtive"));
    expect(credit.slice(0, credit.indexOf("</a>"))).not.toContain("<Facebook");
    const logo = readFileSync("src/assets/4-creative-logo.webp");
    // WebP keeps the transparent cutout at a fraction of the PNG size.
    expect(logo.subarray(0, 4).toString()).toBe("RIFF");
    expect(logo.length).toBeLessThan(40_000);
  });

  it("renders the day picker panel on the overview", () => {
    const overview = readFileSync("src/routes/_authenticated/admin.index.tsx", "utf8");
    expect(overview).toContain("DayAnalyticsPanel");
    expect(overview).toContain('type="date"');
    expect(overview).toContain("summarizeDay");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPublicBookableCategory, isPublicBookablePlan } from "@/lib/booking/public-search";
import { bookingVisibilityIssues } from "@/lib/booking/engine";
import { mapApiCategory, mapApiRate } from "@/lib/api/admin-data";
import { applySiteChanges, connectedSiteData } from "@/lib/dashboard-data";
import { emptyBookingData } from "@/lib/booking/seed";
import type { BookingData, L7 } from "@/lib/booking/types";
import type { StoreData } from "@/lib/types";

const name = (en: string): L7 => ({ en, ar: "", fr: "", de: "", it: "", es: "", ru: "" }) as L7;
const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct #2: explicit is_test flag", () => {
  it("hides flagged rows from visitors even with ordinary names", () => {
    expect(isPublicBookableCategory({ active: true, isTest: true, name: name("Double") })).toBe(
      false,
    );
    expect(isPublicBookableCategory({ active: true, isTest: false, name: name("Double") })).toBe(
      true,
    );
    expect(isPublicBookablePlan({ active: true, isTest: true, name: name("Flexible") })).toBe(
      false,
    );
    expect(isPublicBookablePlan({ active: true, isTest: false, name: name("Flexible") })).toBe(
      true,
    );
    // The name heuristic remains a second line of defence.
    expect(isPublicBookableCategory({ active: true, name: name("Test room") })).toBe(false);
  });

  it("maps is_test through the admin API mappers and diff bodies", () => {
    expect(mapApiCategory({ id: "c1", name: { en: "Garden" }, is_test: true }).isTest).toBe(true);
    expect(mapApiCategory({ id: "c1", name: { en: "Garden" } }).isTest).toBe(false);
    expect(mapApiRate({ id: "p1", category_id: "c1", is_test: true }).isTest).toBe(true);
    expect(mapApiRate({ id: "p1", category_id: "c1" }).isTest).toBe(false);
    const adminData = read("src/lib/api/admin-data.ts");
    expect(adminData).toContain("isTest: c.isTest ?? false");
    expect(adminData).toContain("isTest: p.isTest ?? false");
  });

  it("propagates the flag between booking categories and website rooms", () => {
    const booking: BookingData = {
      ...emptyBookingData(),
      categories: [
        {
          id: "cat-1",
          name: name("Double"),
          description: name(""),
          maxOccupancy: 2,
          beds: "",
          amenities: [],
          photos: [],
          active: true,
          isTest: true,
        },
      ],
      ratePlans: [
        {
          id: "plan-1",
          categoryId: "cat-1",
          name: name("Flexible"),
          nightlyRateMinor: 10000,
          cancellation: "flexible",
          payment: "pay_at_property",
          depositPercent: 0,
          active: true,
          isTest: true,
        },
      ],
    };
    const editorial = {
      version: 4,
      rooms: [],
      bookings: [],
      gallery: [],
      galleryCategories: [],
      content: [],
      faqs: [],
      settings: {
        taxPercent: 0,
        depositPercent: 0,
        childrenEnabled: true,
        maxOccupancyPerRoom: 3,
        contact: { phone: "", email: "", address: "", mapUrl: "" },
        checkInTime: "14:00",
        checkOutTime: "12:00",
        cancellationPolicy: name(""),
      },
    } as StoreData;
    const site = connectedSiteData(editorial, booking);
    expect(site.rooms[0]?.isTest).toBe(true);
    // A test plan never becomes the public base rate.
    expect(site.rooms[0]?.baseRateUSD).toBe(0);
    const unmarked = {
      ...site,
      rooms: site.rooms.map((room) => ({ ...room, isTest: false })),
    };
    const next = applySiteChanges(booking, site, unmarked);
    expect(next.categories[0]?.isTest).toBe(false);
  });

  it("reports test categories as hidden in the dashboard visibility note", () => {
    const data: BookingData = {
      ...emptyBookingData(),
      categories: [
        {
          id: "cat-1",
          name: name("Double"),
          description: name(""),
          maxOccupancy: 2,
          beds: "",
          amenities: [],
          photos: [],
          active: true,
          isTest: true,
        },
      ],
      rooms: [{ id: "room-1", categoryId: "cat-1", label: "1", active: true }],
      ratePlans: [
        {
          id: "plan-1",
          categoryId: "cat-1",
          name: name("Flexible"),
          nightlyRateMinor: 10000,
          cancellation: "flexible",
          payment: "pay_at_property",
          depositPercent: 0,
          active: true,
        },
      ],
    };
    expect(bookingVisibilityIssues(data, "cat-1")).toContain("test_data");
    const onlyTestPlan = {
      ...data,
      categories: data.categories.map((c) => ({ ...c, isTest: false })),
      ratePlans: data.ratePlans.map((p) => ({ ...p, isTest: true })),
    };
    expect(bookingVisibilityIssues(onlyTestPlan, "cat-1")).toContain("no_rate");
  });

  it("migration adds is_test to both tables and backfills heuristic rows", () => {
    const sql = read("backend/migrations/0032_test_data_flag.sql");
    expect(sql).toContain("ALTER TABLE room_categories");
    expect(sql).toContain("ALTER TABLE rate_plans");
    expect(
      sql.match(/ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false/g),
    ).toHaveLength(2);
    expect(sql).toContain("jsonb_each_text");
    expect(sql).not.toContain("DELETE FROM");
  });

  it("server excludes and refuses test rows on every public surface", () => {
    const publicRoutes = read("backend/src/routes/public.ts");
    expect(publicRoutes).toContain("c.active = true AND c.archived = false AND c.is_test = false");
    expect(publicRoutes).toContain(
      "p.is_test = false AND c.active = true AND c.archived = false AND c.is_test = false",
    );
    const booking = read("backend/src/booking.ts");
    // quoteStay (public quote/hold/website booking) refuses by default.
    expect(booking).toContain(
      'const testFilter = options.includeTestData ? "" : " AND is_test = false"',
    );
    // Public availability excludes test categories.
    expect(booking).toContain(
      "WHERE $6::boolean AND active = true AND archived = false AND is_test = false",
    );
    // Staff offline bookings and reschedules keep working on test rows.
    expect(booking).toContain('includeTestData: input.source === "staff"');
    expect(booking).toContain("includeTestData: true");
    const crud = read("backend/src/routes/admin-crud.ts");
    expect(crud).toContain('isTest: "is_test"');
    expect(crud).toContain("isTest: z.boolean().default(false)");
  });

  it("dashboard exposes a toggle and badge for categories and plans", () => {
    for (const path of [
      "src/routes/_authenticated/admin.rates.tsx",
      "src/routes/_authenticated/admin.inventory.tsx",
    ]) {
      const source = read(path);
      expect(source, path).toContain('dc("testDataToggle")');
      expect(source, path).toContain('dc("testDataBadge")');
    }
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    expect(modal).toContain('dc("testDataBadge")');
  });
});

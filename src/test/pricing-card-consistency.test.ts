import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { connectedSiteData } from "@/lib/dashboard-data";
import { seedData } from "@/lib/store";
import { seedBookingData } from "./fixtures/booking-fixture";

describe("placeholder pricing on room cards", () => {
  it("chooses the priced duplicate Single category instead of an empty first match", () => {
    const booking = seedBookingData();
    const pricedSingle = booking.categories[0]!;
    const emptySingle = {
      ...pricedSingle,
      id: "cat-empty-single-duplicate",
      depositPercent: 0,
      publicRooms: [],
    };
    const withPlaceholder = {
      ...booking,
      categories: [
        emptySingle,
        { ...pricedSingle, depositPercent: 25 },
        ...booking.categories.slice(1),
      ],
      ratePlans: booking.ratePlans.map((plan) =>
        plan.categoryId === pricedSingle.id
          ? {
              ...plan,
              nightlyRateMinor: 1500,
              pricingMode: "per_person" as const,
              perPersonRateMinor: 1500,
              occupancyRates: { "1": 1500 },
              payment: "deposit" as const,
              depositPercent: 25,
            }
          : plan,
      ),
    };
    const single = connectedSiteData(seedData(), withPlaceholder).rooms.find(
      (room) => room.category === "single",
    );
    expect(single?.id).toBe(pricedSingle.id);
    expect(single?.baseRateUSD).toBe(15);
    expect(single?.depositPercent).toBe(25);
  });

  it("migration normalizes every fixed category deposit to 25 percent", () => {
    const sql = readFileSync("backend/migrations/0047_placeholder_pricing_consistency.sql", "utf8");
    expect(sql).toContain("SET deposit_percent = 25");
    expect(sql).not.toContain("coalesce(deposit_percent,0) = 0");
    expect(sql).toContain("WHEN 'single' THEN 1500");
    expect(sql).toContain("WHEN 'double' THEN 2000 ELSE 3000");
  });
});

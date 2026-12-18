import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Staff manual booking carried country, arrivalTime, and requests in
// state and sent them to the server, but rendered no inputs for them,
// so a phone or walk-in booking could never record the guest country,
// expected arrival time, or special requests even though the server
// schema accepts them and the dashboard displays arrival time and
// requests. The guest name also stopped typing at 100 while the
// server guest schema allows 120, truncating longer legitimate names.
const modal = readFileSync(
  join(process.cwd(), "src/components/admin/ManualBookingModal.tsx"),
  "utf8",
);

describe("manual booking records the full guest details", () => {
  it("renders country, arrival time, and requests inputs bound to state", () => {
    expect(modal).toContain('id="manual-booking-country"');
    expect(modal).toContain('onChange={(country) => set("country", country)}');
    expect(modal).toContain('type="time"');
    expect(modal).toContain('onChange={(e) => set("arrivalTime", e.target.value)}');
    expect(modal).toContain('onChange={(e) => set("requests", e.target.value)}');
  });

  it("field limits match the server guest schema", () => {
    expect(modal).toContain("maxLength={120}");
    expect(modal).not.toContain("maxLength={100}");
    expect(modal).toContain("maxLength={1000}");
  });

  it("every ops locale carries the new labels", () => {
    const files = [
      "src/lib/tuple-copy/en-ops.ts",
      "src/lib/tuple-copy/ar.ts",
      "src/lib/tuple-copy/de.ts",
      "src/lib/tuple-copy/es.ts",
      "src/lib/tuple-copy/fr.ts",
      "src/lib/tuple-copy/it.ts",
      "src/lib/tuple-copy/ru.ts",
    ];
    for (const file of files) {
      const dict = readFileSync(join(process.cwd(), file), "utf8");
      expect(dict, file).toContain("guestCountry:");
      expect(dict, file).toContain("arrivalTime:");
      expect(dict, file).toContain("guestRequests:");
    }
  });
});

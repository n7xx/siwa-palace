import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Money and percent values are decimal end to end: the backend accepts
// fractional taxPercent and depositPercent, and service fee / base rate
// are stored in minor units but edited in major units. A number input
// without a step defaults to step=1, so the browser treats a valid
// value such as 12.5 as a step mismatch and the spinner jumps by whole
// units. Every decimal field must declare a fractional step and the
// decimal mobile keyboard.
const decimalSurfaces: Record<string, number> = {
  // tax, service fee, plan and room deposit percent, two USD rate fields
  "src/routes/_authenticated/admin.rates.tsx": 6,
  // tax percent (deposit percent lives only in Rates, Instinct #41)
  "src/routes/_authenticated/admin.settings.tsx": 1,
  // room base rate, deposit percent and discount percent
  "src/routes/_authenticated/admin.rooms.tsx": 3,
  // category discount percent
  "src/routes/_authenticated/admin.inventory.tsx": 1,
  // converter amount
  "src/components/admin/ExchangeRateConverter.tsx": 1,
  // record-payment amount plus Tab USD amount
  "src/routes/_authenticated/admin.reservations.tsx": 2,
  // guest max-price filter
  "src/routes/book.index.tsx": 1,
};

describe("decimal input step", () => {
  it("every decimal money/percent field declares step and decimal keyboard", () => {
    for (const [path, expected] of Object.entries(decimalSurfaces)) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      const keyboards = source.match(/inputMode="decimal"/g) ?? [];
      expect(keyboards.length, path).toBe(expected);
      const steps = source.match(/step="(?:0\.01|0\.0001|any)"/g) ?? [];
      expect(steps.length, path).toBeGreaterThanOrEqual(expected);
    }
  });
});

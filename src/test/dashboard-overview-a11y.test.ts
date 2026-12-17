import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const overview = readFileSync(
  join(process.cwd(), "src/routes/_authenticated/admin.index.tsx"),
  "utf8",
);

describe("dashboard overview accessibility", () => {
  it("exposes forecast data as a screen-reader table, not only a chart", () => {
    expect(overview).toContain('<table className="sr-only">');
    expect(overview).toContain('scope="row"');
    expect(overview).toContain("forecast.map");
  });

  it("labels recent-reservation columns and uses Cairo time for activity", () => {
    expect(overview.match(/scope="col"/g)?.length).toBeGreaterThanOrEqual(7);
    expect(overview).toContain('timeZone: "Africa/Cairo"');
  });

  it("caps arrival and departure name hints", () => {
    expect(overview).toContain(".slice(0, 3)");
    expect(overview).toContain("guestHint(arrivals)");
    expect(overview).toContain("guestHint(departures)");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const calendar = readFileSync("src/components/admin/AvailabilityCalendar.tsx", "utf8");

describe("availability calendar status colors", () => {
  it("legend dots use green, orange, red, gray and dark", () => {
    expect(calendar).toContain('available: "bg-emerald-500');
    expect(calendar).toContain('partial: "bg-orange-500');
    expect(calendar).toContain('booked: "bg-red-500');
    expect(calendar).toContain('closed: "bg-zinc-500');
    expect(calendar).toContain('out_of_service: "bg-zinc-900');
    expect(calendar).not.toContain('out_of_service: "bg-border"');
  });

  it("day cells use the same hues at visible strength in light and dark", () => {
    for (const cls of [
      "bg-emerald-500/20",
      "dark:[&_button]:bg-emerald-400/25",
      "bg-orange-500/25",
      "dark:[&_button]:bg-orange-400/30",
      "bg-red-500/20",
      "dark:[&_button]:bg-red-400/25",
      "bg-zinc-500/25",
      "dark:[&_button]:bg-zinc-400/30",
      "bg-zinc-800",
      "dark:[&_button]:bg-zinc-950",
    ])
      expect(calendar).toContain(cls);
    expect(calendar).toContain("available: STATUS_CELL.available");
    expect(calendar).toContain("outOfService: STATUS_CELL.out_of_service");
  });
});

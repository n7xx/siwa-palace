import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const calendar = readFileSync("src/components/admin/AvailabilityCalendar.tsx", "utf8");

describe("availability calendar status colors", () => {
  it("legend dots use explicit inline green, orange, red, gray and dark fills", () => {
    for (const color of ["#22c55e", "#f97316", "#ef4444", "#a1a1aa", "#18181b"])
      expect(calendar).toContain(`backgroundColor: "${color}"`);
    expect(calendar).toContain("style={STATUS_DOT_STYLE[status]}");
    expect(calendar).not.toContain("STATUS_DOT[status]");
  });

  it("day cells use explicit inline status styles, not purgeable utility classes", () => {
    for (const color of ["#bbf7d0", "#fed7aa", "#fecaca", "#d4d4d8", "#27272a"])
      expect(calendar).toContain(`backgroundColor: "${color}"`);
    expect(calendar).toContain("...STATUS_STYLE[day.status]");
    expect(calendar).toContain('!props.modifiers["selected"]');
    expect(calendar).not.toContain("modifiersClassNames");
    expect(calendar).not.toContain("bg-emerald-500/20");
  });

  it("weekday header and date rows share the same seven-column grid in RTL", () => {
    expect(calendar).toContain('weekdays: "grid w-full grid-cols-7 gap-1"');
    expect(calendar).toContain('week: "mt-1 grid w-full grid-cols-7 gap-1"');
    expect(calendar).toContain('day: "min-w-0 w-full p-0 text-center"');
    expect(calendar).toContain('dir={lang === "ar" ? "rtl" : "ltr"}');
  });
});

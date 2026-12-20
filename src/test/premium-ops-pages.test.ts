import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("premium operations dashboard pages", () => {
  it("uses deep flat hierarchy instead of obvious shadows on overview, reservations and deposits", () => {
    for (const page of [
      "src/routes/_authenticated/admin.index.tsx",
      "src/routes/_authenticated/admin.reservations.tsx",
      "src/routes/_authenticated/admin.deposits.tsx",
    ]) {
      const source = read(page);
      expect(source).toContain("border-b border-border");
      expect(source).toContain("gap-px overflow-hidden rounded-2xl border border-border bg-border");
      expect(source).not.toMatch(/shadow-(?!none)/);
      expect(source).not.toContain("bg-gradient");
    }
  });

  it("keeps closures, inventory and calendar premium with subtle borders", () => {
    const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain("icon={CalendarOff}");
    expect(inventory).toContain("rounded-[1.75rem] border bg-card");
    expect(inventory).not.toMatch(/shadow-(?!none)/);
    const calendar = read("src/components/admin/AvailabilityCalendar.tsx");
    expect(calendar).toContain(
      "grid grid-cols-2 gap-1 rounded-full border border-border bg-card p-1",
    );
    expect(calendar).toContain("min-h-12 w-full justify-between gap-3 rounded-full");
    expect(calendar).not.toMatch(/shadow-(?!none)/);
  });
});

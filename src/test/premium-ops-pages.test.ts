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

  it("gives overview, deposits, reservations, closures and inventory a premium shared shell", () => {
    const ui = read("src/components/admin/DashboardUI.tsx");
    // Gradient hero header, stat tiles, panels and empty states.
    expect(ui).toContain("rounded-[1.75rem] border border-border/80 bg-card p-5");
    expect(ui).toContain("from-copper/20 via-transparent to-secondary/60");
    expect(ui).toContain("Siwa Palace");
    expect(ui).toContain(
      "min-h-32 flex-col overflow-hidden rounded-[1.5rem] border border-border bg-card",
    );
    expect(ui).toContain('data-stat-card="compact"');
    expect(ui).not.toContain("shadow-[");
    expect(ui).not.toContain("hover:-translate-y");
    expect(ui).toContain("admin-segmented-scroll");
    expect(ui).toContain("size-16 place-items-center rounded-[1.25rem]");
    const adminUi = read("src/components/admin/AdminUI.tsx");
    expect(adminUi).toContain("min-h-12");
    expect(adminUi).toContain("rounded-2xl border");
    expect(adminUi).toContain("min-h-11 items-center justify-center gap-2 rounded-full");
    expect(adminUi).not.toContain("min-h-10 rounded-md");
    const css = read("src/admin.css");
    expect(css).toContain("border-radius: 28px");
  });

  it("keeps closures, inventory and calendar premium with subtle borders", () => {
    const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain("icon={CalendarOff}");
    expect(inventory).toContain("rounded-[1.75rem] border bg-card");
    expect(inventory).not.toMatch(/shadow-(?!none)/);
    expect(inventory.match(/dc\("closeRooms"\)/g)).toHaveLength(2);
    expect(inventory).toContain('aria-label={`${dc("legacyRoom")}:');
    expect(inventory).toContain('{bc("adm.inv.rooms")}:{" "}');
    const calendar = read("src/components/admin/AvailabilityCalendar.tsx");
    expect(calendar).toContain(
      "grid grid-cols-2 gap-1 rounded-full border border-border bg-card p-1",
    );
    expect(calendar).toContain("min-h-12 w-full justify-between gap-3 rounded-full");
    expect(calendar).not.toMatch(/shadow-(?!none)/);
  });
});

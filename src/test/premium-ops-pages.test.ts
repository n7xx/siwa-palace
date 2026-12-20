import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("premium operations dashboard pages", () => {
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

  it("keeps deposits and reservations cards premium with 44px controls", () => {
    const deposits = read("src/routes/_authenticated/admin.deposits.tsx");
    expect(deposits).toContain('className="space-y-3 p-3 sm:p-4"');
    expect(deposits).toContain("rounded-[1.5rem] border border-border/80 bg-gradient-to-br");
    expect(deposits).toContain("min-h-12 rounded-full ps-11");
    const reservations = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(reservations).toContain('className="space-y-3 p-3 sm:p-4"');
    expect(reservations).toContain("focus-within:ring-4 focus-within:ring-copper/15");
    expect(reservations).not.toContain("rounded-md");
    expect(reservations).not.toContain("min-h-8 px-2");
  });

  it("keeps closures and the availability calendar premium", () => {
    const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain("icon={CalendarOff}");
    expect(inventory).toContain(
      "rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card",
    );
    expect(inventory.match(/dc\("closeRooms"\)/g)).toHaveLength(2);
    expect(inventory).toContain('aria-label={`${dc("legacyRoom")}:');
    expect(inventory).toContain('{bc("adm.inv.rooms")}:{" "}');
    expect(inventory).not.toContain("shadow-[");
    const calendar = read("src/components/admin/AvailabilityCalendar.tsx");
    expect(calendar).toContain("rounded-full border border-border/80 bg-muted/60 p-1.5");
    expect(calendar).toContain("min-h-12 w-full justify-between gap-3 rounded-full");
    expect(calendar).not.toContain("rounded-md");
  });
});

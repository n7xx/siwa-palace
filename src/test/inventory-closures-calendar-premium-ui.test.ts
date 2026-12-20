import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
const calendar = readFileSync("src/components/admin/AvailabilityCalendar.tsx", "utf8");

describe("inventory, closures and calendar premium UI", () => {
  it("uses borders, spacing and typography instead of obvious shadows", () => {
    expect(inventory).not.toContain("shadow");
    expect(calendar).not.toContain("shadow");
  });

  it("gives closures a stat strip and premium closure cards", () => {
    expect(inventory).toContain("data-closure-card");
    expect(inventory).toContain('dc("activeNow")');
    expect(inventory).toContain('dc("upcoming")');
    expect(inventory).toContain("xl:grid-cols-2");
    expect(inventory).toContain("closureCoversRoom(b, room)");
    expect(inventory).toContain('dc("editBlock")');
    expect(inventory).toContain('dc("openBlockDays")');
  });

  it("enriches category and room cards with description and amenities", () => {
    expect(inventory).toContain("importedText(c.description, lang)");
    expect(inventory).toContain("c.amenities.slice(0, 6)");
    expect(inventory).toContain("importedText(r.description, lang)");
    expect(inventory).toContain("(r.amenities ?? []).slice(0, 5)");
  });

  it("sections the category, room and closure forms with sticky save bars", () => {
    expect(inventory).toContain("function FormSection");
    expect(inventory).toContain("function PremiumSaveBar");
    expect(inventory).toContain("sticky bottom-0");
    expect(inventory).toContain("<FormSection icon={Percent}");
    expect(inventory).toContain("<FormSection icon={Power}");
    expect(inventory).toContain("<FormSection icon={CalendarRange}");
    expect(inventory).toContain("border-copper bg-copper/10 font-extrabold");
  });

  it("gives the calendar a premium toolbar, legend, month counts and selected day card", () => {
    expect(calendar).toContain("rounded-full border border-border bg-card p-1");
    expect(calendar).toContain("currentMonthDays.filter");
    expect(calendar).toContain('data-testid="availability-status-legend"');
    expect(calendar).toContain('aria-label={dc("calendarSelectedDay")}');
    expect(calendar).toContain("text-3xl font-extrabold");
    expect(calendar).toContain("minHeight: 54");
    expect(calendar).toContain("gridTemplateColumns: GRID_COLUMNS");
  });

  it("keeps closure logic and conflict handling intact", () => {
    expect(inventory).toContain("onSaveMany");
    expect(inventory).toContain("deleteBlocks(selectedBlocks)");
    expect(calendar).toContain("submitClosure");
    expect(calendar).toContain("onRangeStart={beginRange}");
    expect(calendar).toContain("conflictRows");
  });
});

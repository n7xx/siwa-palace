import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const adminUi = readFileSync("src/components/admin/AdminUI.tsx", "utf8");
const rooms = readFileSync("src/routes/_authenticated/admin.rooms.tsx", "utf8");

describe("edit room dialog UI", () => {
  it("keeps localized language choices in one scrollable non-overlapping row", () => {
    expect(adminUi).toContain("overflow-x-auto");
    expect(adminUi).toContain("min-h-8 shrink-0 whitespace-nowrap rounded-full");
    expect(adminUi).toContain("min-w-40 shrink-0 rounded-full");
    expect(adminUi).toContain("rounded-xl border border-border bg-card/40");
  });

  it("uses the room name as the dialog title and hides the UUID (Instinct #29)", () => {
    expect(rooms).toContain("roomName(editing)");
    expect(rooms).not.toContain("subtitle={isNew ? undefined : editing.id}");
    expect(rooms).not.toContain('`${t("common.edit")} ${editing.id}`');
  });

  it("aligns category and numeric fields despite wrapped labels", () => {
    expect(rooms).toContain('data-testid="edit-room-numeric-fields"');
    expect(rooms).toContain("items-stretch");
    expect(rooms.match(/min-h-10 items-end/g)).toHaveLength(5);
    expect(rooms.match(/mt-auto h-11/g)).toHaveLength(5);
    expect(rooms.match(/dir="ltr"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(rooms).not.toContain('{t("admin.baseRate")} (EGP)');
  });

  it("uses responsive sections and a sticky action footer", () => {
    expect(rooms).toContain("grid-cols-1 items-stretch gap-3");
    expect(rooms).toContain("min-[480px]:grid-cols-2");
    expect(rooms).toContain("lg:grid-cols-5");
    expect(rooms).toContain("sticky -bottom-4");
    expect(adminUi).toContain("max-w-3xl");
  });
});

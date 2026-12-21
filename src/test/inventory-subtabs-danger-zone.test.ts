import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { dashboardCopyFor } from "@/lib/dashboard-copy";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");

describe("inventory sub-tabs and delete danger zone", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("splits categories, physical rooms and archive into sub-tabs with counts", () => {
    expect(inventory).toContain('import { SubTabs, useSubTab } from "@/components/admin/SubTabs"');
    expect(inventory).toContain('{ id: "categories", label: bc("adm.inv.categories")');
    expect(inventory).toContain('id: "rooms"');
    expect(inventory).toContain('label: bc("adm.inv.rooms")');
    expect(inventory).toContain(
      '{ id: "archive", label: dc("archiveRoomsCategories"), count: archiveCount }',
    );
    expect(inventory).toContain('hidden={inventoryTab !== "categories"}');
    expect(inventory).toContain('hidden={inventoryTab !== "rooms"}');
    expect(inventory).toContain('hidden={inventoryTab !== "archive"}');
    // Deep links keep opening the matching tab.
    expect(inventory).toContain('window.location.hash === "#physical-rooms"');
    expect(inventory).toContain('window.location.hash === "#rooms-categories-archive"');
  });

  it("keeps delete off the room card and inside the edit modal danger zone", () => {
    const roomsSection = inventory.slice(
      inventory.indexOf('id="physical-rooms"'),
      inventory.indexOf('id="rooms-categories-archive"'),
    );
    expect(roomsSection).not.toContain('dc("deleteRoom")');
    expect(inventory).toContain("function DangerZone(");
    expect(inventory).toContain('buttonLabel={dc("deleteRoom")}');
    expect(inventory).toContain('buttonLabel={dc("deleteCategory")}');
    // Danger zone only for existing records a writer is editing, never
    // for a brand new room/category still being created.
    expect(inventory).toContain("canWrite && data.rooms.some((x) => x.id === editRoom.id)");
    expect(inventory).toContain("canWrite && data.categories.some((x) => x.id === editCat.id)");
    expect(inventory).toContain("onDelete={onDelete}");
    // Category delete keeps the blocked-by-rooms guard.
    expect(inventory).toContain("() => tryDeleteCategory(editCat)");
    expect(inventory).toContain("setBlockedDeleteCategory(c)");
  });

  it("labels the danger zone in Arabic and English", () => {
    expect(dashboardCopyFor("ar", "dangerZone")).toBe("منطقة الخطر");
    expect(dashboardCopyFor("en", "dangerZone")).toBe("Danger zone");
  });
});

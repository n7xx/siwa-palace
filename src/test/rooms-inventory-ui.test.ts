import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rooms = readFileSync("src/routes/_authenticated/admin.rooms.tsx", "utf8");
const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
const visibility = readFileSync("src/components/admin/BookingVisibilityNote.tsx", "utf8");

describe("rooms and inventory UI", () => {
  it("keeps one category management view and redirects the legacy rooms page", () => {
    expect(rooms).toContain('redirect({ to: "/admin/inventory", hash: "room-categories" })');
    expect(rooms).not.toContain("<table");
    expect(admin).not.toContain('{ to: "/admin/rooms"');
    expect(inventory).toContain('id="room-categories"');
    expect(inventory).toContain('dc("fixedCategoriesHint")');
  });

  it("separates physical rooms with number, category, status and labelled delete", () => {
    expect(inventory).toContain('id="physical-rooms"');
    expect(inventory).toContain('dc("physicalRoomsHint")');
    expect(inventory).toContain('bc("adm.inv.label")');
    expect(inventory).toContain('bc("adm.inv.category")');
    expect(inventory).toContain('bc("adm.pay.status")');
    expect(inventory).toContain('{dc("deleteRoom")}');
    expect(inventory).toContain('dc("roomSearchPlaceholder")');
    expect(inventory).toContain('dc("roomAllCategories")');
    expect(inventory).toContain('dc("roomAllStatuses")');
    expect(inventory).toContain('dc("roomSort")');
    expect(inventory).toContain('dc("showLegacyRooms")');
    expect(inventory).toContain("showLegacyRooms || !isLegacyRoom(room)");
    expect(inventory).toContain("aspect-[16/10]");
    expect(inventory).toContain("sm:grid-cols-2 2xl:grid-cols-3");
  });

  it("names blocking physical rooms and links to their section", () => {
    expect(inventory).toContain("setBlockedDeleteCategory(c)");
    expect(inventory).toContain('dc("categoryDeleteBlocked")');
    expect(inventory).toContain("room.categoryId === blockedDeleteCategory.id");
    expect(inventory).toContain('href="#physical-rooms"');
    expect(inventory).toContain('dc("goToPhysicalRooms")');
  });

  it("keeps Arabic visibility reasons readable instead of one word per line", () => {
    expect(visibility).toContain("max-w-72");
    expect(visibility).toContain("leading-5");
    expect(visibility).toContain("break-words");
  });
});

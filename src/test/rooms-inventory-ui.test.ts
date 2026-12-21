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

  it("exposes a clear rooms and categories archive with safe restore actions", () => {
    expect(inventory).toContain('id="rooms-categories-archive"');
    expect(inventory).toContain('dc("archiveRoomsCategories")');
    expect(inventory).toContain('hidden={inventoryTab !== "archive"}');
    expect(inventory).toContain("<SubTabs");
    expect(inventory).toContain("archivedCategories.map");
    expect(inventory).toContain("archivedRooms.map");
    expect(inventory).toContain('dc("restoreCategory")');
    expect(inventory).toContain('dc("restoreRoomTo")');
    expect(inventory).toContain("restoreArchivedCategory");
    expect(inventory).toContain("restoreArchivedRoom");
    expect(inventory).toContain('dc("restoreCategoryRoomsTo")');
  });

  it("names blocking physical rooms and links to their section", () => {
    expect(inventory).toContain("setBlockedDeleteCategory(c)");
    expect(inventory).toContain('dc("categoryDeleteBlocked")');
    expect(inventory).toContain("room.categoryId === blockedDeleteCategory.id");
    expect(inventory).toContain('href="#physical-rooms"');
    expect(inventory).toContain('dc("goToPhysicalRooms")');
  });

  it("keeps Arabic visibility reasons readable instead of one word per line", () => {
    expect(visibility).toContain("w-full");
    expect(visibility).toContain("rounded-2xl");
    expect(visibility).toContain("TriangleAlert");
    expect(visibility).toContain("BadgeCheck");
    expect(visibility).toContain("leading-5");
    expect(visibility).toContain("break-words");
  });

  it("renders premium room category cards without photos and with labelled premium actions", () => {
    const categories = inventory.slice(
      inventory.indexOf('id="room-categories"'),
      inventory.indexOf('id="physical-rooms"'),
    );
    expect(categories).toContain("data-room-category-card");
    expect(categories).toContain("rounded-[1.75rem]");
    expect(categories).toContain("lg:grid-cols-3");
    expect(categories).toContain("UserRound");
    expect(categories).toContain("UsersRound");
    expect(categories).toContain('bc("adm.inv.maxOcc")');
    expect(categories).toContain('bc("adm.inv.rooms")');
    expect(categories).toContain('dc("editCategory")');
    expect(categories).toContain('dc(c.active ? "deactivate" : "activate")');
    expect(categories).toContain("min-h-11 flex-1 rounded-full");
    expect(categories).toContain("focus-visible:ring-copper");
    expect(categories).toContain("<Power");
    expect(categories).not.toContain("GalleryMediaPreview");
    expect(categories).not.toContain("<img");
  });
});

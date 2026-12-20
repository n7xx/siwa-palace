import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { L7, PhysicalRoom, RoomCategory } from "@/lib/booking/types";
import {
  archivedCategoryRestorePlan,
  archivedRoomRestorePlan,
  canonicalRoomCategories,
  restoreArchivedCategory,
  restoreArchivedRoom,
} from "@/lib/room-categories";

const name = (en: string, ar = ""): L7 =>
  ({ en, ar, fr: "", de: "", it: "", es: "", ru: "" }) as L7;

const category = (
  id: string,
  en: string,
  maxOccupancy: number,
  extra: Partial<RoomCategory> = {},
): RoomCategory => ({
  id,
  name: name(en),
  description: name(""),
  maxOccupancy,
  beds: "",
  amenities: [],
  photos: [],
  active: true,
  archived: false,
  isTest: false,
  ...extra,
});

const room = (id: string, categoryId: string, extra: Partial<PhysicalRoom> = {}): PhysicalRoom => ({
  id,
  categoryId,
  label: id,
  active: false,
  status: "maintenance",
  ...extra,
});

const fixed = () => [
  category("single", "Single", 1),
  category("double", "Double", 2),
  category("triple", "Triple", 3),
];

describe("archived category and room restore", () => {
  it("restores a legacy category's rooms into the matching fixed category", () => {
    const categories = [...fixed(), category("magy", "magy", 2, { active: false, archived: true })];
    const rooms = [room("magy-1", "magy"), room("magy-2", "magy", { active: true })];

    expect(archivedCategoryRestorePlan(categories[3]!, categories, rooms)).toMatchObject({
      mode: "rooms",
      target: { id: "double" },
      roomIds: ["magy-1", "magy-2"],
    });

    const restored = restoreArchivedCategory(categories, rooms, "magy")!;
    expect(restored.rooms).toEqual([
      expect.objectContaining({
        id: "magy-1",
        categoryId: "double",
        active: true,
        status: "in_service",
      }),
      expect.objectContaining({
        id: "magy-2",
        categoryId: "double",
        active: true,
        status: "in_service",
      }),
    ]);
    // The legacy row stays archived for history and no fourth working
    // category appears.
    expect(restored.categories.find((c) => c.id === "magy")).toMatchObject({
      archived: true,
      active: false,
    });
    expect(canonicalRoomCategories(restored.categories).map((c) => c.id)).toEqual([
      "single",
      "double",
      "triple",
    ]);
  });

  it("restores an archived fixed category itself when that kind is missing", () => {
    const categories = [
      category("single", "Single", 1),
      category("triple", "Triple", 3),
      category("old-double", "Double", 2, {
        name: name("Double", "مفردة"),
        description: name("x".repeat(400)),
        photos: ["https://example.com/category.jpg"],
        depositPercent: 140,
        discountPercent: 20,
        discountStartDate: null,
        discountEndDate: null,
        active: false,
        archived: true,
        isTest: true,
      }),
    ];
    // Arabic name clashes with Single, so restore clears only that locale
    // instead of failing the backend duplicate-name check.
    categories[0]!.name = name("Single", "مفردة");
    const rooms = [room("room-201", "old-double")];

    const restored = restoreArchivedCategory(categories, rooms, "old-double")!;
    expect(restored.plan.mode).toBe("category");
    expect(restored.categories.find((c) => c.id === "old-double")).toMatchObject({
      name: { en: "Double", ar: "" },
      maxOccupancy: 2,
      photos: [],
      depositPercent: 100,
      discountPercent: 0,
      discountStartDate: null,
      discountEndDate: null,
      active: true,
      archived: false,
      isTest: false,
    });
    expect(restored.categories.find((c) => c.id === "old-double")!.description.en).toHaveLength(
      300,
    );
    expect(restored.rooms[0]).toMatchObject({
      categoryId: "old-double",
      active: true,
      status: "in_service",
    });
  });

  it("moves rooms out of a duplicate archived fixed category", () => {
    const categories = [
      ...fixed(),
      category("double-old", "Double", 2, { active: false, archived: true }),
    ];
    const restored = restoreArchivedCategory(
      categories,
      [room("room-202", "double-old")],
      "double-old",
    )!;
    expect(restored.plan).toMatchObject({ mode: "rooms", target: { id: "double" } });
    expect(restored.rooms[0]).toMatchObject({ categoryId: "double", active: true });
    expect(restored.categories.find((c) => c.id === "double-old")!.archived).toBe(true);
  });

  it("does not pretend an empty legacy category can restore rooms", () => {
    const categories = [
      ...fixed(),
      category("empty", "Suite", 4, { active: false, archived: true }),
    ];
    expect(archivedCategoryRestorePlan(categories[3]!, categories, [])).toBeNull();
    expect(restoreArchivedCategory(categories, [], "empty")).toBeNull();
  });

  it("returns a legacy category as the missing fixed category instead of unavailable", () => {
    // Double is missing entirely: "magy" (occupancy 2) used to show
    // "restore unavailable" or dump its rooms into Triple. It now
    // returns as Double itself, with its rooms.
    const categories = [
      category("single", "Single", 1),
      category("triple", "Triple", 3),
      category("magy", "magy", 2, {
        name: name("magy", "ماجي"),
        active: false,
        archived: true,
      }),
    ];
    const rooms = [room("magy-1", "magy"), room("magy-2", "magy")];
    expect(archivedCategoryRestorePlan(categories[2]!, categories, rooms)).toMatchObject({
      mode: "category",
      asKind: "double",
      target: { id: "magy" },
      roomIds: ["magy-1", "magy-2"],
    });
    const restored = restoreArchivedCategory(categories, rooms, "magy")!;
    expect(restored.categories.find((c) => c.id === "magy")).toMatchObject({
      name: { en: "Double", ar: "" },
      maxOccupancy: 2,
      active: true,
      archived: false,
    });
    expect(canonicalRoomCategories(restored.categories).map((c) => c.id)).toEqual([
      "single",
      "magy",
      "triple",
    ]);
    expect(restored.rooms.every((r) => r.categoryId === "magy" && r.active)).toBe(true);

    // Even empty, it recreates the missing Double rather than staying
    // permanently unrestorable.
    expect(archivedCategoryRestorePlan(categories[2]!, categories, [])).toMatchObject({
      mode: "category",
      asKind: "double",
      roomIds: [],
    });
  });

  it("restores a legacy room when no working fixed category exists", () => {
    const categories = [category("magy", "magy", 2, { active: false, archived: true })];
    const rooms = [room("magy-1", "magy")];
    expect(archivedRoomRestorePlan(rooms[0]!, categories)).toMatchObject({
      mode: "category",
      asKind: "double",
    });
    const restored = restoreArchivedRoom(categories, rooms, "magy-1")!;
    expect(restored.categories[0]).toMatchObject({
      name: { en: "Double" },
      active: true,
      archived: false,
    });
    expect(restored.rooms[0]).toMatchObject({ categoryId: "magy", active: true });
  });

  it("restores one legacy room into the smallest fixed category that fits", () => {
    const categories = [
      ...fixed(),
      category("suite", "Suite", 4, { active: false, archived: true }),
    ];
    const rooms = [
      room("suite-1", "suite", {
        label: "  Suite 1  ",
        photos: ["http://example.com/old.jpg", "https://example.com/room.jpg"],
        photoAlts: ["old", "Room"],
        sizeSqm: 0,
        notes: "n".repeat(600),
      }),
    ];
    expect(archivedRoomRestorePlan(rooms[0]!, categories)).toMatchObject({
      mode: "rooms",
      target: { id: "triple" },
    });
    const restored = restoreArchivedRoom(categories, rooms, "suite-1")!;
    expect(restored.rooms[0]).toMatchObject({
      categoryId: "triple",
      label: "Suite 1",
      photos: ["https://example.com/room.jpg"],
      photoAlts: ["Room"],
      sizeSqm: null,
      active: true,
      status: "in_service",
    });
    expect(restored.rooms[0]!.notes).toHaveLength(500);
  });

  it("restores the source fixed category with its room and reactivates an inactive target", () => {
    const missingDouble = [
      category("single", "Single", 1),
      category("triple", "Triple", 3),
      category("old-double", "Double", 2, { active: false, archived: true }),
    ];
    const restoredRoom = restoreArchivedRoom(
      missingDouble,
      [room("room-203", "old-double")],
      "room-203",
    )!;
    expect(restoredRoom.plan.mode).toBe("category");
    expect(restoredRoom.categories.find((c) => c.id === "old-double")).toMatchObject({
      active: true,
      archived: false,
    });
    expect(restoredRoom.rooms[0]).toMatchObject({ active: true, status: "in_service" });

    const inactiveDouble = fixed();
    inactiveDouble[1] = { ...inactiveDouble[1]!, active: false };
    const reactivated = restoreArchivedRoom(
      inactiveDouble,
      [room("room-204", "double")],
      "room-204",
    )!;
    expect(reactivated.categories.find((c) => c.id === "double")!.active).toBe(true);
    expect(reactivated.rooms[0]).toMatchObject({ active: true, status: "in_service" });
  });

  it("wires archive buttons to the restore transforms with a clear legacy label", () => {
    const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
    expect(inventory).toContain("restoreArchivedCategory(d.categories, d.rooms, category.id)");
    expect(inventory).toContain("restoreArchivedRoom(d.categories, d.rooms, room.id)");
    expect(inventory).toContain('dc("restoreCategoryRoomsTo")');
    expect(inventory).toContain('dc("restoreCategoryAs")');
    expect(inventory).toContain('"archiveEmptyCategoryStatus"');
    expect(inventory).toContain('dc("archiveEmptyCategoryHint")');
    expect(inventory).toContain('dc("archiveNoArchivedRooms")');
    expect(inventory).toContain('dc("archiveNothingToRestore")');
    expect(inventory).not.toContain('"restoreCategoryEmpty"');
    expect(inventory).toContain('dc("categoryRestored")');
    expect(inventory).toContain('dc("roomRestored")');
    expect(inventory).not.toContain("restorableCategoryKind");
  });
});

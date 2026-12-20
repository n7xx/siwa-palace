import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { groupAllRoomsForClosure } from "@/lib/room-categories";
import type { PhysicalRoom, RoomCategory } from "@/lib/booking/types";

const calendar = readFileSync("src/components/admin/AvailabilityCalendar.tsx", "utf8");
const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");

function category(
  id: string,
  en: string,
  maxOccupancy: number,
  extra: Partial<RoomCategory> = {},
): RoomCategory {
  return {
    id,
    name: { en, ar: en, fr: en, de: en, it: en, es: en, ru: en },
    description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
    maxOccupancy,
    beds: "",
    amenities: [],
    photos: [],
    active: true,
    ...extra,
  };
}

function room(id: string, categoryId: string, label: string, active = true): PhysicalRoom {
  return { id, categoryId, label, active };
}

const categories = [
  category("triple", "Triple", 3),
  category("magy", "magy", 2, { archived: true, active: false }),
  category("single", "Single", 1),
  category("double", "Double", 2),
];
const rooms = [
  room("magy-1", "magy", "magy 1"),
  room("single-1", "single", "SYN-20261220-VERIFY CHECK ROOM 1"),
  room("double-1", "double", "SYN18-D101"),
  room("double-2", "double", "SYN18-D102", false),
  room("triple-1", "triple", "SYN18-T201"),
  room("magy-2", "magy", "magy 2"),
  room("orphan", "missing", "U15A-101"),
];

describe("closure droplist shows every actual room", () => {
  it("groups canonical rooms first and keeps legacy, inactive and orphan rooms", () => {
    const groups = groupAllRoomsForClosure(categories, rooms);
    expect(groups.map((group) => group.category?.name.en ?? "missing")).toEqual([
      "Single",
      "Double",
      "Triple",
      "magy",
      "missing",
    ]);
    expect(groups.flatMap((group) => group.rooms.map((entry) => entry.id))).toEqual([
      "single-1",
      "double-1",
      "double-2",
      "triple-1",
      "magy-1",
      "magy-2",
      "orphan",
    ]);
    expect(groups.find((group) => group.category?.id === "magy")?.legacy).toBe(true);
    expect(groups.at(-1)?.legacy).toBe(true);
  });

  it("searches by room label and by category name", () => {
    expect(
      groupAllRoomsForClosure(categories, rooms, "d102").flatMap((group) =>
        group.rooms.map((entry) => entry.id),
      ),
    ).toEqual(["double-2"]);
    expect(
      groupAllRoomsForClosure(categories, rooms, "magy").flatMap((group) =>
        group.rooms.map((entry) => entry.id),
      ),
    ).toEqual(["magy-1", "magy-2"]);
  });

  it("calendar and closure modal use all rooms with grouped search and scroll", () => {
    expect(calendar).toContain("const rooms = data.rooms;");
    expect(calendar).toContain("groupAllRoomsForClosure(data.categories, rooms, roomSearch");
    expect(calendar).toContain('data-testid={mode === "room" ? "closure-all-rooms-droplist"');
    expect(calendar).toContain('dc("roomSearchPlaceholder")');
    expect(calendar).toContain("max-h-80 overflow-y-auto overscroll-contain");
    expect(calendar).not.toContain(
      "data.rooms.filter((room) => categories.some((c) => c.id === room.categoryId))",
    );
    expect(inventory).toContain("const rooms = data.rooms;");
    expect(inventory).toContain('data-testid="closure-all-rooms-list"');
    expect(inventory).toContain("groupAllRoomsForClosure(data.categories, rooms, roomSearch");
  });
});

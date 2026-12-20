import type { PhysicalRoom, RoomCategory } from "./booking/types";

export const CANONICAL_ROOM_CATEGORIES = [
  { kind: "single", label: "Single", maxOccupancy: 1 },
  { kind: "double", label: "Double", maxOccupancy: 2 },
  { kind: "triple", label: "Triple", maxOccupancy: 3 },
] as const;

export type CanonicalRoomKind = (typeof CANONICAL_ROOM_CATEGORIES)[number]["kind"];

export function canonicalRoomKind(
  category: Pick<RoomCategory, "name" | "maxOccupancy" | "archived">,
): CanonicalRoomKind | null {
  if (category.archived) return null;
  const en = category.name.en.trim().toLowerCase();
  const match = CANONICAL_ROOM_CATEGORIES.find(
    (entry) => entry.kind === en && entry.maxOccupancy === category.maxOccupancy,
  );
  return match?.kind ?? null;
}

export function isCanonicalRoomCategory(
  category: Pick<RoomCategory, "name" | "maxOccupancy" | "archived">,
): boolean {
  return canonicalRoomKind(category) !== null;
}

/** Working surfaces only ever show Single, Double and Triple, in that order. */
export function canonicalRoomCategories(categories: RoomCategory[]): RoomCategory[] {
  return CANONICAL_ROOM_CATEGORIES.flatMap((entry) => {
    const category = categories.find((candidate) => canonicalRoomKind(candidate) === entry.kind);
    return category ? [category] : [];
  });
}

export interface ClosureRoomGroup {
  category: RoomCategory | null;
  rooms: PhysicalRoom[];
  legacy: boolean;
}

function closureSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase();
}

/**
 * Every physical room that exists, grouped for closure selection.
 * Canonical Single/Double/Triple groups come first. Rooms attached to
 * legacy, archived, inactive or missing categories are deliberately kept:
 * hiding them made the closure droplist show only a subset of the hotel.
 * Search matches a room label or its category text; a category match keeps
 * every room in that group.
 */
export function groupAllRoomsForClosure(
  categories: RoomCategory[],
  rooms: PhysicalRoom[],
  search = "",
  categorySearchText: (category: RoomCategory) => string = (category) =>
    Object.values(category.name).join(" "),
): ClosureRoomGroup[] {
  const query = closureSearchText(search);
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const canonical = canonicalRoomCategories(categories);
  const canonicalIds = new Set(canonical.map((category) => category.id));
  const otherCategories = categories
    .filter((category) => !canonicalIds.has(category.id))
    .sort((a, b) =>
      (a.name.en || a.id).localeCompare(b.name.en || b.id, undefined, { sensitivity: "base" }),
    );
  const orderedCategories: Array<RoomCategory | null> = [...canonical, ...otherCategories, null];

  return orderedCategories.flatMap((category) => {
    const groupedRooms = rooms.filter((room) =>
      category ? room.categoryId === category.id : !categoryById.has(room.categoryId),
    );
    if (!groupedRooms.length) return [];

    const categoryMatches =
      !query ||
      (category ? closureSearchText(categorySearchText(category)).includes(query) : false);
    const visibleRooms = categoryMatches
      ? groupedRooms
      : groupedRooms.filter((room) => closureSearchText(room.label).includes(query));
    if (!visibleRooms.length) return [];

    return [
      {
        category,
        rooms: visibleRooms,
        legacy: !category || !canonicalIds.has(category.id),
      },
    ];
  });
}

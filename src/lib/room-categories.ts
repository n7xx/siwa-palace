import type { RoomCategory } from "./booking/types";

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

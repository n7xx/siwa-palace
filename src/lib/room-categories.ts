import type { PhysicalRoom, RoomCategory } from "./booking/types";

export const CANONICAL_ROOM_CATEGORIES = [
  { kind: "single", label: "Single", minOccupancy: 1, maxOccupancy: 1 },
  { kind: "double", label: "Double", minOccupancy: 1, maxOccupancy: 2 },
  { kind: "triple", label: "Triple", minOccupancy: 2, maxOccupancy: 3 },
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

export interface ArchiveRestorePlan {
  /** category: the archived row itself returns. rooms: its rooms return into target. */
  mode: "category" | "rooms";
  target: RoomCategory;
  roomIds: string[];
  /**
   * Set when a legacy row returns as the fixed category matching its
   * occupancy because that fixed category is missing (for example an
   * archived "magy" with occupancy 2 returning as Double). Without this,
   * such a row was permanently "restore unavailable" even though no
   * working Double existed to receive its rooms.
   */
  asKind?: CanonicalRoomKind;
}

export interface ArchiveRestoreResult {
  categories: RoomCategory[];
  rooms: PhysicalRoom[];
  plan: ArchiveRestorePlan;
}

function canonicalKindIgnoringArchived(
  category: Pick<RoomCategory, "name" | "maxOccupancy">,
): CanonicalRoomKind | null {
  const en = category.name.en.trim().toLowerCase();
  return (
    CANONICAL_ROOM_CATEGORIES.find(
      (entry) => entry.kind === en && entry.maxOccupancy === category.maxOccupancy,
    )?.kind ?? null
  );
}

function missingKindForOccupancy(
  categories: RoomCategory[],
  occupancy: number,
): CanonicalRoomKind | null {
  const wanted = Math.min(3, Math.max(1, Math.round(occupancy) || 2));
  const entry = CANONICAL_ROOM_CATEGORIES.find((candidate) => candidate.maxOccupancy === wanted);
  if (!entry) return null;
  const canonical = canonicalRoomCategories(categories);
  return canonical.some((candidate) => canonicalRoomKind(candidate) === entry.kind)
    ? null
    : entry.kind;
}

function targetCanonicalForOccupancy(
  categories: RoomCategory[],
  occupancy: number,
): RoomCategory | null {
  const canonical = canonicalRoomCategories(categories);
  if (!canonical.length) return null;
  const wanted = Math.min(3, Math.max(1, Math.round(occupancy) || 2));
  return (
    canonical.find((category) => category.maxOccupancy >= wanted) ??
    canonical[canonical.length - 1] ??
    null
  );
}

/**
 * Why archived categories looked unrestorable: the old UI only enabled
 * restore when the archived row was Single/Double/Triple AND that kind was
 * missing. On a live catalog all three fixed categories already exist, so
 * every legacy row (for example "magy") was permanently "unavailable".
 *
 * The hotel still has exactly three working categories, so a legacy row
 * cannot return as a fourth category. Restoring it instead returns all of
 * its physical rooms into the fixed category matching its occupancy. The
 * legacy row stays archived for reservation/rate-plan history. If the
 * archived row is itself a missing Single/Double/Triple, it returns as
 * that category, together with its rooms.
 */
export function archivedCategoryRestorePlan(
  category: RoomCategory,
  categories: RoomCategory[],
  rooms: PhysicalRoom[],
): ArchiveRestorePlan | null {
  const canonical = canonicalRoomCategories(categories);
  if (canonical.some((candidate) => candidate.id === category.id)) return null;
  const roomIds = rooms.filter((room) => room.categoryId === category.id).map((room) => room.id);
  const kind = canonicalKindIgnoringArchived(category);
  if (kind && !canonical.some((candidate) => canonicalRoomKind(candidate) === kind)) {
    return { mode: "category", target: category, roomIds, asKind: kind };
  }
  // The fixed category matching this row's occupancy is missing, so the
  // row itself can return as that category (even when it currently has
  // no rooms: that recreates the missing Single/Double/Triple). When all
  // three fixed categories already exist and the row has no rooms, there
  // is genuinely nothing to restore: its rooms were already moved into
  // a working category, or it never had any, and it cannot return as a
  // fourth category. The UI says exactly that instead of a bare
  // "restore unavailable".
  const missingKind = missingKindForOccupancy(categories, category.maxOccupancy);
  if (missingKind) {
    return { mode: "category", target: category, roomIds, asKind: missingKind };
  }
  if (!roomIds.length) return null;
  const target = targetCanonicalForOccupancy(categories, category.maxOccupancy);
  return target ? { mode: "rooms", target, roomIds } : null;
}

export function archivedRoomRestorePlan(
  room: PhysicalRoom,
  categories: RoomCategory[],
): ArchiveRestorePlan | null {
  const canonical = canonicalRoomCategories(categories);
  const source = categories.find((category) => category.id === room.categoryId);
  if (source && canonical.some((candidate) => candidate.id === source.id)) {
    return { mode: "rooms", target: source, roomIds: [room.id] };
  }
  const sourceKind = source ? canonicalKindIgnoringArchived(source) : null;
  if (
    source &&
    sourceKind &&
    !canonical.some((candidate) => canonicalRoomKind(candidate) === sourceKind)
  ) {
    return { mode: "category", target: source, roomIds: [room.id], asKind: sourceKind };
  }
  const target = targetCanonicalForOccupancy(categories, source?.maxOccupancy ?? 2);
  if (target) return { mode: "rooms", target, roomIds: [room.id] };
  // No working fixed category exists at all: return the room's own
  // legacy category as the fixed kind matching its occupancy instead of
  // leaving the room unrestorable.
  if (source) {
    const missingKind = missingKindForOccupancy(categories, source.maxOccupancy);
    if (missingKind) {
      return { mode: "category", target: source, roomIds: [room.id], asKind: missingKind };
    }
  }
  return null;
}

const clampPercent = (value: number | undefined) =>
  Math.min(100, Math.max(0, Number.isFinite(value) ? (value as number) : 0));

function localizedWithinLimit<T extends Record<string, string>>(value: T, max: number): T {
  return Object.fromEntries(
    Object.entries(value).map(([locale, text]) => [locale, String(text ?? "").slice(0, max)]),
  ) as T;
}

function restoredCategory(
  category: RoomCategory,
  categories: RoomCategory[],
  asKind?: CanonicalRoomKind,
): RoomCategory {
  const kind = asKind ?? canonicalKindIgnoringArchived(category);
  const entry = CANONICAL_ROOM_CATEGORIES.find((candidate) => candidate.kind === kind);
  const discountPercent = clampPercent(category.discountPercent);
  const discountValid =
    discountPercent > 0 &&
    !!category.discountStartDate &&
    !!category.discountEndDate &&
    category.discountEndDate >= category.discountStartDate;
  const { publicRooms: _publicRooms, ...rest } = category;
  return {
    ...rest,
    name: localizedWithinLimit(
      Object.fromEntries(
        Object.entries(
          entry && canonicalKindIgnoringArchived(category) !== entry.kind
            ? // Converting a legacy row (for example "magy") into the
              // missing fixed category: its old localized names describe
              // the legacy row, not Double, so they do not carry over.
              Object.fromEntries(
                Object.keys(category.name).map((locale) => [
                  locale,
                  locale === "en" ? entry.label : "",
                ]),
              )
            : entry
              ? { ...category.name, en: entry.label }
              : category.name,
        ).map(([locale, text]) => {
          const normalized = String(text ?? "")
            .trim()
            .toLowerCase();
          const clashes =
            locale !== "en" &&
            normalized.length > 0 &&
            categories.some(
              (candidate) =>
                candidate.id !== category.id &&
                candidate.archived !== true &&
                String((candidate.name as Record<string, string>)[locale] ?? "")
                  .trim()
                  .toLowerCase() === normalized,
            );
          return [locale, clashes ? "" : text];
        }),
      ) as RoomCategory["name"],
      60,
    ),
    description: localizedWithinLimit(category.description, 300),
    maxOccupancy: entry?.maxOccupancy ?? category.maxOccupancy,
    minOccupancy: entry?.minOccupancy ?? category.minOccupancy ?? 1,
    beds: (category.beds ?? "").slice(0, 200),
    amenities: (category.amenities ?? []).slice(0, 100).map((item) => item.slice(0, 120)),
    // Categories have no photos; photos belong to physical rooms.
    photos: [],
    depositPercent: clampPercent(category.depositPercent),
    discountPercent: discountValid ? discountPercent : 0,
    discountStartDate: discountValid ? category.discountStartDate : null,
    discountEndDate: discountValid ? category.discountEndDate : null,
    active: true,
    archived: false,
    isTest: false,
  };
}

function restoredRoom(room: PhysicalRoom, categoryId: string): PhysicalRoom {
  const photos = (room.photos ?? [])
    .filter((url) => url.startsWith("https://") || url.startsWith("storage://"))
    .slice(0, 100);
  const photoAlts = (room.photos ?? [])
    .map((url, index) => ({ url, alt: room.photoAlts?.[index] ?? "" }))
    .filter(({ url }) => url.startsWith("https://") || url.startsWith("storage://"))
    .slice(0, 100)
    .map(({ alt }) => alt.slice(0, 300));
  return {
    ...room,
    categoryId,
    label: room.label.trim().slice(0, 120) || room.id.slice(0, 120),
    ...(room.description ? { description: localizedWithinLimit(room.description, 1000) } : {}),
    amenities: (room.amenities ?? []).slice(0, 100).map((item) => item.slice(0, 120)),
    photos,
    photoAlts,
    beds: (room.beds ?? "").slice(0, 200),
    sizeSqm:
      room.sizeSqm !== null &&
      room.sizeSqm !== undefined &&
      Number.isFinite(room.sizeSqm) &&
      room.sizeSqm > 0 &&
      room.sizeSqm <= 1000
        ? room.sizeSqm
        : null,
    floorLabel: (room.floorLabel ?? "").slice(0, 80),
    viewLabel: (room.viewLabel ?? "").slice(0, 120),
    status: "in_service",
    notes: (room.notes ?? "").slice(0, 500),
    active: true,
  };
}

function applyArchiveRestore(
  categories: RoomCategory[],
  rooms: PhysicalRoom[],
  plan: ArchiveRestorePlan,
): ArchiveRestoreResult {
  const roomIds = new Set(plan.roomIds);
  return {
    plan,
    categories: categories.map((category) =>
      category.id === plan.target.id
        ? restoredCategory(category, categories, plan.asKind)
        : category,
    ),
    rooms: rooms.map((room) => (roomIds.has(room.id) ? restoredRoom(room, plan.target.id) : room)),
  };
}

export function restoreArchivedCategory(
  categories: RoomCategory[],
  rooms: PhysicalRoom[],
  categoryId: string,
): ArchiveRestoreResult | null {
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category) return null;
  const plan = archivedCategoryRestorePlan(category, categories, rooms);
  return plan ? applyArchiveRestore(categories, rooms, plan) : null;
}

export function restoreArchivedRoom(
  categories: RoomCategory[],
  rooms: PhysicalRoom[],
  roomId: string,
): ArchiveRestoreResult | null {
  const room = rooms.find((candidate) => candidate.id === roomId);
  if (!room) return null;
  const plan = archivedRoomRestorePlan(room, categories);
  return plan ? applyArchiveRestore(categories, rooms, plan) : null;
}

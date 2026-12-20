import type { StoreData, Room } from "./types";
import type { BookingData } from "./booking/types";
import { classifyPersistedMedia } from "./legacy-media";
import { CANONICAL_ROOM_CATEGORIES, canonicalRoomKind } from "./room-categories";

/** Booking categories are the source of truth for saleable website rooms. */
export function connectedSiteData(editorial: StoreData, booking: BookingData): StoreData {
  // Duplicate canonical rows can exist after imports/restores. Booking can
  // sell the priced row while a first-match card projection showed an empty
  // duplicate, so cards deliberately choose the most complete row per kind:
  // an active priced plan first, then physical rooms, then deposit.
  const cardCategories = CANONICAL_ROOM_CATEGORIES.flatMap((entry) => {
    const candidates = booking.categories.filter(
      (candidate) => canonicalRoomKind(candidate) === entry.kind,
    );
    const score = (candidate: (typeof candidates)[number]) =>
      (booking.ratePlans.some(
        (plan) =>
          plan.categoryId === candidate.id &&
          plan.active &&
          !plan.archived &&
          !plan.isTest &&
          (plan.nightlyRateMinor > 0 || (plan.perPersonRateMinor ?? 0) > 0),
      )
        ? 4
        : 0) +
      ((candidate.publicRooms?.length ?? 0) > 0 ||
      booking.rooms.some((room) => room.categoryId === candidate.id && room.active)
        ? 2
        : 0) +
      ((candidate.depositPercent ?? 0) > 0 ? 1 : 0);
    const best = [...candidates].sort((a, b) => score(b) - score(a))[0];
    return best ? [best] : [];
  });
  const rooms: Room[] = cardCategories.map((c) => {
    const previous = editorial.rooms.find((r) => r.id === c.id);
    const rates = booking.ratePlans.filter(
      (p) => p.categoryId === c.id && p.active && !p.archived && !p.isTest,
    );
    const physical = (
      c.publicRooms?.length
        ? c.publicRooms
        : booking.rooms.filter(
            (r) => r.categoryId === c.id && r.active && (r.status ?? "in_service") === "in_service",
          )
    ).map((r) => ({
      id: r.id,
      label: r.label,
      description: r.description ?? { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
      amenities: r.amenities ?? [],
      images: (r.photos ?? []).flatMap((url, i) => {
        if (url.startsWith("storage://")) return [];
        const media = classifyPersistedMedia(url, false);
        return [
          {
            id: `${r.id}-${i}`,
            url: media.url,
            alt: r.photoAlts?.[i]?.trim() || r.label,
            isPlaceholder: media.isPlaceholder,
          },
        ];
      }),
      beds: r.beds ?? "",
      sizeSqm: r.sizeSqm ?? null,
      floorLabel: r.floorLabel ?? "",
      viewLabel: r.viewLabel ?? "",
      status: r.status ?? "in_service",
    }));
    const roomPhotos = physical.flatMap((r) => r.images);
    return {
      physicalRooms: physical,
      id: c.id,
      name: c.name,
      description: c.description,
      category: canonicalRoomKind(c) ?? "double",
      capacity: c.maxOccupancy,
      minCapacity: c.minOccupancy ?? (c.maxOccupancy === 3 ? 2 : 1),
      pricingMode: rates.some((p) => p.pricingMode === "per_person") ? "per_person" : "room",
      perPersonRateUSD:
        (rates
          .map((p) => p.perPersonRateMinor ?? 0)
          .filter((rate) => rate > 0)
          .sort((a, b) => a - b)[0] ?? 0) / 100,
      occupancyRatesUSD: Object.fromEntries(
        Object.entries(rates[0]?.occupancyRates ?? {}).map(([guests, rate]) => [
          guests,
          (rate ?? 0) / 100,
        ]),
      ),
      inventory: booking.rooms.filter((r) => r.categoryId === c.id && r.active).length,
      baseRateUSD: rates.length
        ? (rates
            .map((p) => {
              const minGuests = c.minOccupancy ?? (c.maxOccupancy === 3 ? 2 : 1);
              const explicit = p.occupancyRates?.[String(minGuests) as "1" | "2" | "3"];
              if (explicit && explicit > 0) return explicit;
              if (p.pricingMode === "per_person" && (p.perPersonRateMinor ?? 0) > 0) {
                return (p.perPersonRateMinor ?? 0) * minGuests;
              }
              return p.nightlyRateMinor;
            })
            .filter((rate) => rate > 0)
            .sort((a, b) => a - b)[0] ?? 0) / 100
        : 0,
      depositPercent: c.depositPercent ?? 0,
      discountPercent: c.discountPercent ?? 0,
      discountStartDate: c.discountStartDate ?? null,
      discountEndDate: c.discountEndDate ?? null,
      amenities: c.amenities,
      images: roomPhotos,
      active: c.active,
      isTest: c.isTest ?? false,
      sample: c.sample ?? false,
    };
  });
  return {
    ...editorial,
    // Only the three real categories exist on the website. Editorial
    // leftovers may fill a missing canonical kind, never add a fourth.
    rooms: [
      ...rooms,
      ...editorial.rooms.filter(
        (r) =>
          ["single", "double", "triple"].includes(r.category) &&
          !rooms.some((room) => room.category === r.category),
      ),
    ],
    settings: {
      ...editorial.settings,
      taxPercent: booking.settings.taxPercent,
      checkInTime: booking.settings.checkInTime,
      checkOutTime: booking.settings.checkOutTime,
      contact: {
        ...editorial.settings.contact,
        // Booking settings win when loaded, but an empty booking value
        // (rooms fetch not finished/failed) must not erase the contact
        // details the public site projection already supplied.
        email: booking.settings.contactEmail || editorial.settings.contact.email,
        phone: booking.settings.contactPhone || editorial.settings.contact.phone,
      },
    },
  };
}

export function applySiteChanges(
  booking: BookingData,
  before: StoreData,
  next: StoreData,
): BookingData {
  let result = booking;
  if (before.settings !== next.settings)
    result = {
      ...result,
      settings: {
        ...result.settings,
        taxPercent: next.settings.taxPercent,
        checkInTime: next.settings.checkInTime,
        checkOutTime: next.settings.checkOutTime,
        contactEmail: next.settings.contact.email,
        contactPhone: next.settings.contact.phone,
      },
    };
  if (before.rooms !== next.rooms) {
    const changed = next.rooms.filter(
      (r) => JSON.stringify(before.rooms.find((old) => old.id === r.id)) !== JSON.stringify(r),
    );
    for (const room of changed) {
      const current = result.categories.find((c) => c.id === room.id);
      const canonical = current ? canonicalRoomKind(current) : null;
      const canonicalEntry = CANONICAL_ROOM_CATEGORIES.find((entry) => entry.kind === canonical);
      const category = {
        id: room.id,
        // The website editor can translate a category, but its canonical
        // English identity and occupancy are fixed to Single/Double/Triple.
        name: canonicalEntry ? { ...room.name, en: canonicalEntry.label } : room.name,
        description: room.description,
        maxOccupancy: canonicalEntry?.maxOccupancy ?? room.capacity,
        minOccupancy: canonicalEntry?.minOccupancy ?? room.minCapacity ?? 1,
        beds: current?.beds ?? "",
        amenities: room.amenities,
        photos: room.images.filter((i) => i.url).map((i) => i.url),
        depositPercent: room.depositPercent ?? current?.depositPercent ?? 0,
        discountPercent: room.discountPercent ?? current?.discountPercent ?? 0,
        discountStartDate:
          room.discountPercent !== undefined
            ? (room.discountStartDate ?? null)
            : (current?.discountStartDate ?? null),
        discountEndDate:
          room.discountPercent !== undefined
            ? (room.discountEndDate ?? null)
            : (current?.discountEndDate ?? null),
        active: room.active,
        archived: current?.archived ?? false,
        ...(current?.publicRooms ? { publicRooms: current.publicRooms } : {}),
        isTest: room.isTest ?? false,
        sample: room.sample ?? false,
      };
      const oldRoom = before.rooms.find((r) => r.id === room.id);
      if (oldRoom && oldRoom.baseRateUSD !== room.baseRateUSD) {
        const cheapest = result.ratePlans
          .filter((p) => p.categoryId === room.id && p.active)
          .sort((a, b) => a.nightlyRateMinor - b.nightlyRateMinor)[0];
        if (cheapest)
          result = {
            ...result,
            ratePlans: result.ratePlans.map((p) =>
              p.id === cheapest.id
                ? {
                    ...p,
                    nightlyRateMinor: Math.round(room.baseRateUSD * 100),
                    active: room.baseRateUSD > 0,
                  }
                : p,
            ),
          };
      }
      const existing = result.rooms.filter((r) => r.categoryId === room.id);
      const addition = Array.from(
        { length: Math.max(0, room.inventory - existing.length) },
        (_, i) => ({
          id: `${room.id}-unit-${existing.length + i + 1}`,
          categoryId: room.id,
          label: `${room.name.en} ${existing.length + i + 1}`,
          active: true,
          sample: room.sample ?? false,
        }),
      );
      result = {
        ...result,
        categories: current
          ? result.categories.map((c) => (c.id === room.id ? category : c))
          : [...result.categories, category],
        rooms: [
          ...result.rooms.map((r) =>
            r.categoryId === room.id
              ? { ...r, active: existing.findIndex((x) => x.id === r.id) < room.inventory }
              : r,
          ),
          ...addition,
        ],
        ratePlans: result.ratePlans.some((p) => p.categoryId === room.id)
          ? result.ratePlans
          : [
              ...result.ratePlans,
              {
                id: `rate-${room.id}`,
                categoryId: room.id,
                name: room.name,
                nightlyRateMinor: Math.round(room.baseRateUSD * 100),
                cancellation: "flexible",
                payment: "pay_at_property",
                depositPercent: 0,
                active: room.baseRateUSD > 0,
                isTest: room.isTest ?? false,
                sample: room.sample ?? false,
              },
            ],
      };
    }
    const removed = before.rooms.filter((r) => !next.rooms.some((n) => n.id === r.id));
    if (removed.length) {
      const removedIds = new Set(removed.map((r) => r.id));
      result = {
        ...result,
        categories: result.categories.filter((c) => !removedIds.has(c.id)),
        ratePlans: result.ratePlans.filter((plan) => !removedIds.has(plan.categoryId)),
        blocks: result.blocks.filter(
          (b) => !(b.scope === "category" && b.categoryId && removedIds.has(b.categoryId)),
        ),
      };
    }
  }
  return result;
}

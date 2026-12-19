import type { StoreData, Room } from "./types";
import type { BookingData } from "./booking/types";
import { classifyPersistedMedia } from "./legacy-media";

/** Booking categories are the source of truth for saleable website rooms. */
export function connectedSiteData(editorial: StoreData, booking: BookingData): StoreData {
  const rooms: Room[] = booking.categories.map((c) => {
    const previous = editorial.rooms.find((r) => r.id === c.id);
    const rates = booking.ratePlans.filter((p) => p.categoryId === c.id && p.active && !p.isTest);
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      category:
        previous?.category ??
        (c.maxOccupancy === 1 ? "single" : c.maxOccupancy === 2 ? "double" : "triple"),
      capacity: c.maxOccupancy,
      inventory: booking.rooms.filter((r) => r.categoryId === c.id && r.active).length,
      baseRateUSD: rates.length ? Math.min(...rates.map((p) => p.nightlyRateMinor)) / 100 : 0,
      depositPercent: c.depositPercent ?? 0,
      discountPercent: c.discountPercent ?? 0,
      discountStartDate: c.discountStartDate ?? null,
      discountEndDate: c.discountEndDate ?? null,
      amenities: c.amenities,
      images: c.photos.map((url, i) => {
        const media = classifyPersistedMedia(url, false);
        return {
          id: `${c.id}-${i}`,
          url: media.url,
          alt: c.name.en,
          isPlaceholder: media.isPlaceholder,
        };
      }),
      active: c.active,
      isTest: c.isTest ?? false,
      sample: c.sample ?? false,
    };
  });
  return {
    ...editorial,
    rooms: [
      ...rooms,
      ...editorial.rooms.filter((r) => !booking.categories.some((c) => c.id === r.id)),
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
      const category = {
        id: room.id,
        name: room.name,
        description: room.description,
        maxOccupancy: room.capacity,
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

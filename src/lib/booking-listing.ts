import source from "./booking-listing-source.json";
import { bookingPhotoAssets } from "./booking-photo-assets";
import { listingRecord, type ListingCopyKey } from "./booking-listing-copy";
import { isTupleCopyLoaded } from "./tuple-copy";
import type { BookingData, RoomCategory } from "./booking/types";
import type { ContentBlock, FAQ, GalleryItem, Lang, StoreData } from "./types";
import { PLACEHOLDER_CAPTION } from "./legacy-media";

export const BOOKING_LISTING_URL = source.url;
export const LISTING_REVISION = 1;
export const listingSource = source;
// The real room categories are Single, Double and Triple. Double and
// Triple keep their owner-listing descriptions and photos; Single has no
// listing source, so it seeds with no invented amenities, area or photos
// and no inventory or price, exactly like the other seeded categories.
const specifications = [
  {
    id: "listing-single",
    key: "single",
    beds: 1,
    description: "roomNote",
    coverId: 0,
    sourceIndex: -1,
  },
  {
    id: "listing-double",
    key: "double",
    beds: 2,
    description: "roomDoubleBody",
    coverId: 510467840,
    sourceIndex: 0,
  },
  {
    id: "listing-triple",
    key: "triple",
    beds: 3,
    description: "roomTripleBody",
    coverId: 510467844,
    sourceIndex: 1,
  },
] as const;
const standardAmenities: ListingCopyKey[] = [
  "privateBathroom",
  "shower",
  "bath",
  "toiletries",
  "towels",
  "toilet",
  "toiletPaper",
  "gardenView",
  "clothesRack",
  "groundFloor",
  "nonSmoking",
];

export const listedRooms = specifications.map((spec) => {
  const room = spec.sourceIndex >= 0 ? source.roomTypes[spec.sourceIndex] : undefined;
  return {
    ...spec,
    bookingId: room?.bookingId,
    areaM2: room?.areaM2 ?? null,
    maxPersons: room?.maxPersons,
    maxGuests: room?.maxGuests,
    maxChildren: room?.maxChildren,
    photoIds: spec.coverId
      ? [spec.coverId, ...(room?.photoIds ?? []).filter((id) => id !== spec.coverId)]
      : [],
    amenities: spec.sourceIndex >= 0 ? standardAmenities : ([] as ListingCopyKey[]),
  };
});

export function listingPhoto(id: number): string {
  return bookingPhotoAssets[id as keyof typeof bookingPhotoAssets] ?? "";
}
export function listedRoom(id: string) {
  return listedRooms.find((room) => room.id === id);
}
export function listedRoomPhotos(id: string) {
  return (listedRoom(id)?.photoIds ?? [])
    .map((photo) => ({ url: listingPhoto(photo), alt: PLACEHOLDER_CAPTION.en }))
    .filter((photo) => photo.url);
}

const ALL_LANGS: Lang[] = ["en", "ar", "fr", "de", "it", "es", "ru"];

/**
 * One-time imports persist seven-language records, so they only run once
 * every language has loaded (loadAllTupleCopy); until then the import is
 * deferred unchanged instead of storing English as other languages.
 */
function allCopyLoaded(): boolean {
  return ALL_LANGS.every((lang) => isTupleCopyLoaded(lang));
}

/** Descriptions only: importing a listing never creates stock, rates, bookings or payments. */
export function importListingBooking(data: BookingData): BookingData {
  if (data.listingImport === LISTING_REVISION || !allCopyLoaded()) return data;
  const categories: RoomCategory[] = listedRooms.map((room) => ({
    id: room.id,
    name: listingRecord(room.key),
    description: listingRecord(room.description),
    beds: room.beds === 1 ? "1 single bed" : room.beds === 2 ? "2 single beds" : "3 single beds",
    maxOccupancy: room.beds,
    minOccupancy: room.beds === 3 ? 2 : 1,
    amenities: room.amenities.map((key) => listingRecord(key).en),
    photos: listedRoomPhotos(room.id).map((photo) => photo.url),
    active: true,
    sample: false,
  }));
  return {
    ...data,
    listingImport: LISTING_REVISION,
    categories: [
      ...data.categories,
      ...categories.filter(
        (category) => !data.categories.some((existing) => existing.id === category.id),
      ),
    ],
  };
}

const contentSpec: { id: string; key: string; title: ListingCopyKey; body: ListingCopyKey }[] = [
  { id: "listing-home-overview", key: "home.listing", title: "name", body: "description" },
  { id: "listing-about-overview", key: "about.listing", title: "overview", body: "description" },
  {
    id: "listing-about-location",
    key: "about.listingLocation",
    title: "location",
    body: "distance",
  },
];
const faqSpec: [string, ListingCopyKey, ListingCopyKey][] = [
  ["listing-pool", "poolQuestion", "poolAnswer"],
  ["listing-pets", "petsQuestion", "pets"],
  ["listing-children", "children", "childrenBody"],
  ["listing-cancellation", "cancellation", "cancellationBody"],
];

/** One-time import ledger prevents hidden, edited or deleted owner records being resurrected. */
export function importListingEditorial(data: StoreData): StoreData {
  if (data.listingImport === LISTING_REVISION || !allCopyLoaded()) return data;
  const content: ContentBlock[] = contentSpec.map((record) => ({
    ...record,
    title: listingRecord(record.title),
    body: listingRecord(record.body),
    status: "published",
  }));
  const faqs: FAQ[] = faqSpec.map(([id, question, answer]) => ({
    id,
    question: listingRecord(question),
    answer: listingRecord(answer),
    status: "published",
  }));
  const roomPhotoIds = new Set(listedRooms.flatMap((room) => room.photoIds));
  const ordered = [
    928885334,
    778740439,
    656741354,
    510467822,
    918602133,
    918601822,
    915385847,
    915386191,
    ...source.photoIds,
  ];
  const gallery: GalleryItem[] = [...new Set(ordered)].map((id, order) => ({
    id: `listing-photo-${id}`,
    url: listingPhoto(id),
    type: "image",
    categoryId: null,
    category:
      id === 928885334
        ? "hero"
        : id === 656741354
          ? "about-story"
          : id === 510467822
            ? "experience"
            : roomPhotoIds.has(id)
              ? "rooms"
              : "property",
    caption: { ...PLACEHOLDER_CAPTION },
    alt: PLACEHOLDER_CAPTION.en,
    visible: true,
    order: 1000 + order,
    isPlaceholder: true,
    sample: false,
  }));
  return {
    ...data,
    listingImport: LISTING_REVISION,
    gallery: [
      ...data.gallery,
      ...gallery.filter(
        (photo) =>
          photo.url &&
          !data.gallery.some((existing) => existing.id === photo.id || existing.url === photo.url),
      ),
    ],
    content: [
      ...data.content,
      ...content.filter(
        (record) =>
          !data.content.some(
            (existing) => existing.id === record.id || existing.key === record.key,
          ),
      ),
    ],
    faqs: [
      ...data.faqs,
      ...faqs.filter((record) => !data.faqs.some((existing) => existing.id === record.id)),
    ],
    settings: {
      ...data.settings,
      contact: {
        ...data.settings.contact,
        address: data.settings.contact.address || listingRecord("address").en,
        mapUrl:
          data.settings.contact.mapUrl ||
          `https://www.google.com/maps/search/?api=1&query=${source.property.location.latitude},${source.property.location.longitude}`,
      },
    },
  };
}

export const listingFacilities: ListingCopyKey[] = [
  "pool",
  "garden",
  "restaurant",
  "bar",
  "parking",
  "transfer",
  "nonSmoking",
  "roomService",
  "reception",
  "hotTub",
  "spring",
  "breakfast",
  "pets",
];

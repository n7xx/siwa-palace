import type {
  Booking,
  ContentBlock,
  FAQ,
  GalleryItem,
  Room,
  Settings,
  StoreData,
} from "./types";
import { nightsBetween } from "./currency";
import { enrichEditorialDemo } from "./dashboard-demo";
import { importListingEditorial } from './booking-listing';

const STORAGE_KEY = "siwapalace.store.v1";
export const SCHEMA_VERSION = 3;

const L = (en: string, ar = "") => ({
  en,
  ar,
  fr: "",
  de: "",
  it: "",
  es: "",
  ru: "",
});

function seedContent(): ContentBlock[] {
  // Seeded as needs_verification: these describe the property and must be
  // confirmed by the owner before they are published as factual information.
  return [
    {
      id: "cb-intro",
      key: "home.intro",
      title: L("A lodge shaped by the oasis"),
      body: L(
        "Siwa Palace is an eco-lodge in Siwa Oasis, Egypt. This section is editable by the owner and will hold the verified story of the property once supplied.",
      ),
      status: "needs_verification",
    },
    {
      id: "cb-experience",
      key: "home.experience",
      title: L("The Siwa experience"),
      body: L(
        "Siwa Oasis is known for its palm groves, salt lakes, springs and desert landscapes. Owner-approved details about the local experience will be published here.",
      ),
      status: "needs_verification",
    },
    {
      id: "cb-story",
      key: "about.story",
      title: L("Our story"),
      body: L(
        "The history of Siwa Palace will be written here once verified by the owner. No claims are published until confirmed.",
      ),
      status: "needs_verification",
    },
    {
      id: "cb-getting-here",
      key: "about.gettingHere",
      title: L("Getting here"),
      body: L(
        "Travel directions to the property will be supplied by the owner and published here.",
      ),
      status: "needs_verification",
    },
  ];
}

function seedSettings(): Settings {
  return {
    // Demonstration conversion rates per 1 EGP — clearly labeled, not live.
    demoRates: { EGP: 1, USD: 0.02, EUR: 0.0185, GBP: 0.0157 },
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: "", email: "", address: "", mapUrl: "" },
    checkInTime: "14:00",
    checkOutTime: "12:00",
    cancellationPolicy: L(
      "The cancellation policy will be published here once configured by the owner.",
    ),
  };
}

export function seedData(): StoreData {
  return {
    version: SCHEMA_VERSION,
    // No sample inventory, bookings, gallery or FAQs: only owner-entered records.
    rooms: [],
    bookings: [],
    gallery: [],
    content: seedContent(),
    faqs: [],
    settings: seedSettings(),
  };
}

const CONTENT_STATUSES = ["draft", "needs_verification", "approved", "published"] as const;

/** Migrate a v1 store (boolean `published`) to v2 (`status` workflow). */
function migrateV1(d: StoreData): StoreData {
  const toStatus = (rec: { status?: string; published?: boolean }) =>
    CONTENT_STATUSES.includes(rec.status as never)
      ? (rec.status as (typeof CONTENT_STATUSES)[number])
      : rec.published
        ? "published"
        : "draft";
  return {
    ...d,
    version: 2,
    content: d.content.map((c) => {
      const { published: _p, ...rest } = c as ContentBlock & { published?: boolean };
      return { ...rest, status: toStatus(c) };
    }),
    faqs: d.faqs.map((f) => {
      const { published: _p, ...rest } = f as FAQ & { published?: boolean };
      return { ...rest, status: toStatus(f) };
    }),
  };
}

/** v2 → v3: strip shipped sample rooms, sample bookings, placeholder gallery and demo FAQs. */
function migrateV2(d: StoreData): StoreData {
  const sampleRoom = /^room-\d\d$/;
  const sampleRoomIds = new Set(d.rooms.filter((r) => sampleRoom.test(r.id)).map((r) => r.id));
  return {
    ...d,
    version: 3,
    rooms: d.rooms.filter((r) => !sampleRoomIds.has(r.id)),
    bookings: d.bookings.filter((b) => !sampleRoomIds.has(b.roomId) && b.paymentMethod !== "card_demo"),
    gallery: d.gallery.filter((g) => !g.isPlaceholder && !!g.url),
    faqs: d.faqs.filter((f) => f.id !== "faq-1" && f.id !== "faq-2"),
  };
}

function validate(data: unknown): data is StoreData {
  const d = data as StoreData;
  return (
    !!d &&
    d.version === SCHEMA_VERSION &&
    Array.isArray(d.rooms) &&
    Array.isArray(d.bookings) &&
    Array.isArray(d.gallery) &&
    Array.isArray(d.content) &&
    Array.isArray(d.faqs) &&
    !!d.settings
  );
}

export function loadStore(): StoreData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = importListingEditorial(enrichEditorialDemo(seedData()));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    let parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1) {
      parsed = migrateV1(parsed);
      parsed = migrateV2(parsed);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    if (parsed && parsed.version === 2) {
      parsed = migrateV2(parsed);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    if (validate(parsed)) {
      if (!localStorage.getItem(STORAGE_KEY + '.dashboard-demo-v1')) {
        const next = importListingEditorial(enrichEditorialDemo(parsed));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        localStorage.setItem(STORAGE_KEY + '.dashboard-demo-v1', 'true');
        return next;
      }
      const next = importListingEditorial(parsed);
      if (next !== parsed) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    }
    // Malformed or outdated: back up and reseed rather than silently erase.
    localStorage.setItem(STORAGE_KEY + ".backup-" + Date.now(), raw);
    const fresh = importListingEditorial(seedData());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return importListingEditorial(seedData());
  }
}

export function saveStore(data: StoreData): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  window.dispatchEvent(new Event('siwa-editorial-change'));
}

export function resetStore(): StoreData {
  const fresh = importListingEditorial(seedData());
  saveStore(fresh);
  return fresh;
}

// ---------- Availability ----------

function rangesOverlap(aIn: string, aOut: string, bIn: string, bOut: string): boolean {
  return aIn < bOut && bIn < aOut;
}

/** Units of a room already taken by active bookings overlapping [checkIn, checkOut). */
export function bookedUnits(
  bookings: Booking[],
  roomId: string,
  checkIn: string,
  checkOut: string,
  excludeBookingId?: string,
): number {
  return bookings
    .filter(
      (b) =>
        b.roomId === roomId &&
        b.status !== "cancelled" &&
        b.id !== excludeBookingId &&
        rangesOverlap(b.checkIn, b.checkOut, checkIn, checkOut),
    )
    .reduce((sum, b) => sum + b.rooms, 0);
}

export function availableUnits(
  room: Room,
  bookings: Booking[],
  checkIn: string,
  checkOut: string,
  excludeBookingId?: string,
): number {
  return (
    room.inventory -
    bookedUnits(bookings, room.id, checkIn, checkOut, excludeBookingId)
  );
}

export function makeReference(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let ref = "SP-";
  for (let i = 0; i < 6; i++) ref += chars[Math.floor(Math.random() * chars.length)];
  return ref;
}

export function bookingTotal(
  room: Room,
  checkIn: string,
  checkOut: string,
  rooms: number,
  settings: Settings,
): { nights: number; subtotal: number; tax: number; total: number; deposit: number } {
  const nights = Math.max(0, nightsBetween(checkIn, checkOut));
  const subtotal = nights * room.baseRateEGP * rooms;
  const tax = Math.round(subtotal * (settings.taxPercent / 100));
  const total = subtotal + tax;
  const deposit = Math.round(total * (settings.depositPercent / 100));
  return { nights, subtotal, tax, total, deposit };
}

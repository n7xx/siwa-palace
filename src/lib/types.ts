export type Lang = "ar" | "en" | "fr" | "de" | "it" | "es" | "ru";
export type Currency = "EGP" | "USD" | "EUR" | "GBP";
export type RoomCategory = "single" | "double" | "triple";
export type BookingStatus = "pending" | "confirmed" | "cancelled";
export type PaymentState = "not_paid" | "simulated_paid" | "demo_failed" | "pay_at_property";

export interface RoomImage {
  id: string;
  url: string; // empty => neutral placeholder rendered
  alt: string;
  isPlaceholder: boolean;
}

export interface PhysicalRoomDetails {
  id: string;
  label: string;
  description: Record<Lang, string>;
  amenities: string[];
  images: RoomImage[];
  beds: string;
  sizeSqm: number | null;
  floorLabel: string;
  viewLabel: string;
  status: string;
}

export interface Room {
  sample?: boolean;
  physicalRooms?: PhysicalRoomDetails[];
  /** Test data (category is_test): dashboard-only, never public. */
  isTest?: boolean;
  id: string;
  name: Record<Lang, string>;
  description: Record<Lang, string>;
  category: RoomCategory;
  capacity: number; // max guests
  minCapacity?: number;
  pricingMode?: "room" | "per_person";
  perPersonRateUSD?: number;
  occupancyRatesUSD?: Partial<Record<"1" | "2" | "3", number>>;
  inventory: number; // number of physical rooms of this record
  baseRateUSD: number; // per night, USD only
  depositPercent?: number; // room-level deposit percentage, 0-100
  discountPercent?: number; // category discount percent, 0-100
  discountStartDate?: string | null | undefined; // first discounted night, inclusive
  discountEndDate?: string | null | undefined; // last discounted night, inclusive
  amenities: string[];
  images: RoomImage[];
  active: boolean;
}

export interface Booking {
  id: string;
  reference: string;
  roomId: string;
  checkIn: string; // ISO date
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  notes: string;
  status: BookingStatus;
  paymentState: PaymentState;
  paymentMethod: "card_demo" | "pay_at_property";
  totalUSD: number;
  nights: number;
  createdAt: string;
  source: "guest" | "manual";
}

/**
 * Dashboard-managed gallery category. The slug is the stable identifier
 * media slots resolve through and never changes after creation; name and
 * description are localized owner text. Only active categories, in this
 * order, fill the website media slots; the public gallery shows only
 * the curated home-impressions category.
 */
export interface GalleryCategory {
  id: string;
  slug: string;
  name: Record<Lang, string>;
  description: Record<Lang, string>;
  active: boolean;
  order: number;
}

export interface GalleryItem {
  sample?: boolean;
  id: string;
  url: string;
  /** Short-lived signed URL for public rendering; url stays durable for saves. */
  displayUrl?: string;
  srcSet?: string | undefined;
  type: "image" | "video";
  /** Assigned gallery category, or null when uncategorized. */
  categoryId: string | null;
  /** Legacy slug mirror of the assigned category, kept for media slots. */
  category: string;
  caption: Record<Lang, string>;
  alt: string;
  visible: boolean;
  order: number;
  isPlaceholder: boolean;
}

/** Editorial workflow state. Only "published" content may appear publicly. */
export type ContentStatus = "draft" | "needs_verification" | "approved" | "published";

export interface ContentBlock {
  sample?: boolean;
  id: string;
  key: string; // e.g. home.intro, about.story
  title: Record<Lang, string>;
  body: Record<Lang, string>;
  status: ContentStatus;
}

export interface FAQ {
  sample?: boolean;
  id: string;
  question: Record<Lang, string>;
  answer: Record<Lang, string>;
  status: ContentStatus;
}

export interface Settings {
  taxPercent: number; // 0 = unconfigured
  depositPercent: number; // 0 = unconfigured
  childrenEnabled: boolean;
  maxOccupancyPerRoom: number;
  contact: { phone: string; email: string; address: string; mapUrl: string };
  checkInTime: string;
  checkOutTime: string;
  cancellationPolicy: Record<Lang, string>;
}

export interface StoreData {
  version: number;
  listingImport?: number;
  rooms: Room[];
  bookings: Booking[];
  gallery: GalleryItem[];
  galleryCategories: GalleryCategory[];
  content: ContentBlock[];
  faqs: FAQ[];
  settings: Settings;
}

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

export interface Room {
  sample?: boolean;
  id: string;
  name: Record<Lang, string>;
  description: Record<Lang, string>;
  category: RoomCategory;
  capacity: number; // max guests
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

export interface GalleryItem {
  sample?: boolean;
  id: string;
  url: string;
  /** Short-lived signed URL for public rendering; url stays durable for saves. */
  displayUrl?: string;
  type: "image" | "video";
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
  content: ContentBlock[];
  faqs: FAQ[];
  settings: Settings;
}

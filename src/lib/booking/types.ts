import type { Lang } from "../types";

export type L7 = Record<Lang, string>;
export type ISODate = string; // "YYYY-MM-DD"

export interface RoomCategory {
  id: string;
  name: L7;
  description: L7;
  maxOccupancy: number;
  beds: string;
  amenities: string[];
  photos: string[];
  /** Room-level deposit percentage (0-100); authoritative for deposit rate plans. */
  depositPercent?: number;
  /** Discount percent (0-100) for nights inside the inclusive window below. */
  discountPercent?: number;
  discountStartDate?: ISODate | null | undefined;
  discountEndDate?: ISODate | null | undefined;
  active: boolean;
  /** Historical non-Single/Double/Triple row, retained but hidden. */
  archived?: boolean;
  /** Public physical-room details nested by /public/rooms. */
  publicRooms?: PhysicalRoom[];
  /** Test data (is_test): dashboard-visible, never shown or sold publicly. */
  isTest?: boolean;
  sample?: boolean;
}

export type RoomStatus = "in_service" | "maintenance" | "out_of_service";

export interface PhysicalRoom {
  id: string;
  categoryId: string;
  label: string;
  description?: L7;
  amenities?: string[];
  photos?: string[];
  photoAlts?: string[];
  beds?: string;
  sizeSqm?: number | null;
  floorLabel?: string;
  viewLabel?: string;
  active: boolean;
  /** Operational status; only active, in-service rooms can be sold. */
  status?: RoomStatus;
  notes?: string;
  sample?: boolean;
}

export type CancellationKind = "flexible" | "non_refundable";
export type PaymentKind = "pay_at_property" | "deposit" | "full_prepay";
export type PaymentChoice = "deposit" | "full";

export interface RatePlan {
  id: string;
  categoryId: string;
  name: L7;
  /** Nightly rate in integer minor units of the base currency (USD cents). */
  nightlyRateMinor: number;
  cancellation: CancellationKind;
  payment: PaymentKind;
  /** For payment === "deposit": percent of total due now (1-100). */
  depositPercent: number;
  active: boolean;
  /** Soft-archived: hidden from booking and the working list, restorable, never deleted. */
  archived?: boolean;
  /** Public physical-room details nested by /public/rooms. */
  publicRooms?: PhysicalRoom[];
  /** Test data (is_test): dashboard-visible, never shown or sold publicly. */
  isTest?: boolean;
  sample?: boolean;
  /** Stay restrictions (nights); default 1–60. */
  minNights?: number;
  maxNights?: number;
  /** Date-range prices [start, end) in minor units that replace the base nightly rate. */
  seasonalRates?: SeasonalRate[];
  /**
   * Occupancy pricing (0045): whole-room nightly price in minor units by
   * guest count. Null/undefined = not set. Precedence per room: occupancy
   * price, else per-person price x guests when enabled, else the existing
   * nightly rate (seasonal, else base).
   */
  occupancy1RateMinor?: number | null;
  occupancy2RateMinor?: number | null;
  occupancy3RateMinor?: number | null;
  perPersonPricingEnabled?: boolean;
  perPersonRateMinor?: number | null;
}

export interface SeasonalRate {
  start: ISODate;
  end: ISODate;
  nightlyRateMinor: number;
  label?: string;
}

export type ClosureScope = "room" | "category" | "all";

export interface InventoryBlock {
  id: string;
  /** What is closed: one physical room, a whole category, or all rooms. */
  scope?: ClosureScope;
  roomId: string | null;
  categoryId?: string | null | undefined;
  start: ISODate; // first closed night, inclusive
  end: ISODate; // reopening date, exclusive
  reason: string;
}

export type ReservationStatus =
  | "pending"
  | "awaiting_payment"
  | "confirmed"
  | "cancelled"
  | "expired"
  | "payment_failed"
  | "refund_pending"
  | "refunded";

export interface GuestInfo {
  name: string;
  email: string;
  phone: string;
  country: string;
  arrivalTime: string;
  requests: string;
}

export interface NightlyRate {
  date: ISODate;
  /**
   * Payable rate after any category discount. Per room when every room
   * prices the same; totalRateMinor is authoritative for uneven parties.
   */
  rateMinor: number;
  originalRateMinor?: number;
  discountPercent?: number;
  /** Payable total for all rooms that night (occupancy pricing, 0045). */
  totalRateMinor?: number;
  originalTotalRateMinor?: number;
}

export type OccupancyPricingSource = "occupancy" | "per_person" | "nightly" | "mixed";

/** How the frozen price was resolved per room (0045). */
export interface OccupancyPricing {
  guestsPerRoom: number[];
  source: OccupancyPricingSource;
}

export interface PriceBreakdown {
  currency: "USD";
  nightly: NightlyRate[];
  originalSubtotalMinor?: number;
  discountMinor?: number;
  discountPercent?: number;
  discountStartDate?: ISODate;
  discountEndDate?: ISODate;
  subtotalMinor: number;
  occupancyPricing?: OccupancyPricing;
  taxPercent: number;
  taxMinor: number;
  feesMinor: number;
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
}

export type ReservationSourceChannel =
  | "website"
  | "phone"
  | "walk_in"
  | "email"
  | "messenger"
  | "whatsapp"
  | "booking_com"
  | "expedia"
  | "other";

export interface Reservation {
  id: string;
  reference: string;
  categoryId: string;
  roomId: string | null;
  /** Exact physical rooms frozen at creation; staff cannot swap them. */
  roomIds?: string[];
  roomLabels?: string[];
  ratePlanId: string;
  checkIn: ISODate;
  checkOut: ISODate;
  nights: number;
  rooms: number;
  adults: number;
  children: number;
  guest: GuestInfo;
  /** Signed-in guest who made the booking (set by the server). */
  guestUserId?: string;
  status: ReservationStatus;
  /** Frozen at creation: later rate edits never change existing reservations. */
  price: PriceBreakdown;
  ratePlanSnapshot: {
    name: L7;
    cancellation: CancellationKind;
    payment: PaymentKind;
    paymentChoice?: PaymentChoice | null;
    depositPercent?: number;
    occupancyPricing?: OccupancyPricing;
    discountPercent?: number;
    discountStartDate?: ISODate;
    discountEndDate?: ISODate;
    categoryId?: string;
    roomIds?: string[];
    roomLabels?: string[];
  };
  createdAt: string;
  updatedAt: string;
  /** Internal staff notes — never shown to guests. */
  notes: string;
  /** Staff member responsible for this booking. */
  assignedTo?: string | null;
  paymentDueAt?: string | null;
  tabPaymentLinkUrl?: string | null;
  tabPaymentLinkSentAt?: string | null;
  tabPaymentLinkEmailDeliveredAt?: string | null;
  tabPaymentLinkEmailDeliveryFailedAt?: string | null;
  tabPaymentLinkAccountSeenAt?: string | null;
  /** Soft-archive timestamp; archived rows are hidden from working lists, never deleted. */
  archivedAt?: string | null;
  source?: "website" | "staff";
  sourceChannel?: ReservationSourceChannel;
  externalReference?: string | null;
  commissionMinor?: number;
}

export type PaymentStatus =
  "succeeded" | "failed" | "pending" | "refund_pending" | "refund_completed";
export type PaymentMethod = "cash" | "card_terminal" | "bank_transfer" | "online_gateway" | "other";
export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "card_terminal", "bank_transfer", "other"];

export interface PaymentRecord {
  id: string;
  reservationId: string;
  kind: "payment" | "refund";
  amountMinor: number;
  currency: "USD";
  status: PaymentStatus;
  /** USD base amount; equal to amountMinor. */
  baseAmountMinor?: number;
  exchangeRate?: number;
  /** Refunds are USD only. */
  originalPaymentId?: string;
  createdAt: string;
  /** How the money was received; online gateway entries come only from the provider callback. */
  method: PaymentMethod;
  note?: string;
  recordedBy?: string | null;
  externalReference?: string | null;
}

export interface Hold {
  id: string;
  categoryId: string;
  checkIn: ISODate;
  checkOut: ISODate;
  rooms: number;
  expiresAt: number; // epoch ms
  reservationId: string | null;
}

export interface AuditEvent {
  id: string;
  at: string;
  action: string;
  detail: string;
  reservationId?: string | null;
  actor?: string | null;
  /** Structured old/new values (e.g. rescheduled dates). */
  data?: Record<string, unknown>;
}

export interface BookingSettings {
  baseCurrency: "USD";
  taxPercent: number;
  serviceFeeMinor: number;
  holdMinutes: number;
  /** Hours an offline pending reservation holds its room before auto-expiry. */
  offlinePendingHoldHours: number;
  checkInTime: string;
  checkOutTime: string;
  contactEmail: string;
  contactPhone: string;
}

export interface BookingData {
  version: number;
  listingImport?: number;
  categories: RoomCategory[];
  rooms: PhysicalRoom[];
  ratePlans: RatePlan[];
  blocks: InventoryBlock[];
  reservations: Reservation[];
  payments: PaymentRecord[];
  holds: Hold[];
  settings: BookingSettings;
  audit: AuditEvent[];
}

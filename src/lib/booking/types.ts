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
  active: boolean;
  sample?: boolean;
}

export type RoomStatus = "in_service" | "maintenance" | "out_of_service";

export interface PhysicalRoom {
  id: string;
  categoryId: string;
  label: string;
  active: boolean;
  /** Operational status; only active, in-service rooms can be sold. */
  status?: RoomStatus;
  notes?: string;
  sample?: boolean;
}

export type CancellationKind = "flexible" | "non_refundable";
export type PaymentKind = "pay_at_property" | "deposit" | "full_prepay";

export interface RatePlan {
  id: string;
  categoryId: string;
  name: L7;
  /** Nightly rate in integer minor units of the base currency (EGP piasters). */
  nightlyRateMinor: number;
  cancellation: CancellationKind;
  payment: PaymentKind;
  /** For payment === "deposit": percent of total due now (1-100). */
  depositPercent: number;
  active: boolean;
  sample?: boolean;
  /** Stay restrictions (nights); default 1–60. */
  minNights?: number;
  maxNights?: number;
  /** Date-range prices [start, end) in minor units that replace the base nightly rate. */
  seasonalRates?: SeasonalRate[];
}

export interface SeasonalRate {
  start: ISODate;
  end: ISODate;
  nightlyRateMinor: number;
  label?: string;
}

export interface InventoryBlock {
  id: string;
  roomId: string;
  start: ISODate; // inclusive
  end: ISODate; // exclusive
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
  rateMinor: number;
}

export interface PriceBreakdown {
  currency: string;
  nightly: NightlyRate[];
  subtotalMinor: number;
  taxPercent: number;
  taxMinor: number;
  feesMinor: number;
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
}

export interface Reservation {
  id: string;
  reference: string;
  categoryId: string;
  roomId: string | null;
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
    depositPercent?: number;
  };
  createdAt: string;
  updatedAt: string;
  /** Internal staff notes — never shown to guests. */
  notes: string;
  /** Staff member responsible for this booking. */
  assignedTo?: string | null;
  paymentDueAt?: string | null;
  source?: "website" | "staff";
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
  currency: string;
  status: PaymentStatus;
  /** Frozen EGP equivalent and FX rate at the time money moved. */
  baseAmountMinor?: number;
  exchangeRate?: number;
  /** Refunds retain the currency and rate of the original payment. */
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
  baseCurrency: "EGP";
  taxPercent: number;
  serviceFeeMinor: number;
  holdMinutes: number;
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

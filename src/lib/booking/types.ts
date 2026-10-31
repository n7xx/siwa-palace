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
  active: boolean;
  sample?: boolean;
}

export interface PhysicalRoom {
  id: string;
  categoryId: string;
  label: string;
  active: boolean;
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
  /** Account attribution in this browser's local demo; not an authorization boundary. */
  guestUserId?: string;
  status: ReservationStatus;
  /** Frozen at creation: later rate edits never change existing reservations. */
  price: PriceBreakdown;
  ratePlanSnapshot: { name: L7; cancellation: CancellationKind; payment: PaymentKind };
  createdAt: string;
  updatedAt: string;
  notes: string;
  sample?: boolean;
}

export type SimulatedPaymentStatus =
  | "simulated_success"
  | "simulated_failed"
  | "simulated_pending"
  | "simulated_refund_pending"
  | "simulated_refund_completed";

export interface PaymentRecord {
  id: string;
  reservationId: string;
  kind: "payment" | "refund";
  amountMinor: number;
  currency: string;
  status: SimulatedPaymentStatus;
  /** Frozen EGP equivalent and demo FX rate; absent on legacy EGP records. */
  baseAmountMinor?: number;
  exchangeRate?: number;
  /** Refunds retain the currency and rate of the original payment. */
  originalPaymentId?: string;
  createdAt: string;
  /** Always true — no real money ever moves in this development build. */
  simulated: true;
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

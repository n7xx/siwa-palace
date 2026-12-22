import { createHash, createHmac, randomInt, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { audit, hashToken, safeHashEqual } from "./identity.js";
import { phoneLast4Matches } from "./manage-link.js";
import { isTestMarkedName } from "./public-inventory.js";

/**
 * Booking domain service: server-side pricing, category availability, holds,
 * reservation creation, and guest change requests.
 *
 * Behavior ported from the previous schema (create_public_reservation,
 * guest_cancel_reservation, assert_available, reservation_transition_allowed)
 * and the frontend pricing engine (quote). Deliberate deviations, all
 * documented in docs/PHASE3_BACKEND_STATUS.md:
 *   - holds are persistent, token-guarded rows that freeze the quoted price;
 *   - idempotency keys carry a payload fingerprint: replaying the same
 *     payload returns the original result, reusing the key with a different
 *     payload is a 409 instead of leaking the original reference;
 *   - guest cancellation/date changes are requests management reviews;
 *     the reservation never changes from the public manage page.
 *
 * Concurrency: every inventory mutation for a category runs in one
 * transaction under a 64-bit category advisory lock, so simultaneous
 * website and offline requests cannot oversell category inventory. Lock
 * order is always: idempotency key, then category, then exact rooms in
 * room-id order, then the hold/reservation row. Migration 0022 adds the
 * database-level last line of defense: triggers serialize each exact room
 * and reject overlapping blocking reservations, unexpired holds, and
 * inventory blocks even on paths that do not take the category lock.
 *
 * Dates are hotel nights [check_in, check_out). "Today" is the UTC date,
 * matching the previous server (current_date on a UTC database and
 * todayISO() in the pricing engine).
 */

export class BookingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const fail = (status: number, code: string): never => {
  throw new BookingError(status, code);
};

async function lockReservationCategory(client: PoolClient, categoryId: string): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 727022))`, [
    `reservation-category:${categoryId}`,
  ]);
}

/**
 * A lock timeout/deadlock means another transaction won the same inventory
 * race and this request must retry against fresh availability. It is a
 * conflict, never a reason to proceed or to surface a 500.
 */
function rethrowInventoryConflict(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === "23P01" || code === "55P03" || code === "40P01") {
    fail(409, "sold_out");
  }
  throw error;
}

export const BLOCKING_STATUSES = ["pending", "awaiting_payment", "confirmed"] as const;

/** Reservation state machine, identical to reservation_transition_allowed. */
export const RESERVATION_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["awaiting_payment", "confirmed", "cancelled", "expired"],
  awaiting_payment: ["confirmed", "payment_failed", "cancelled", "expired"],
  payment_failed: ["awaiting_payment", "cancelled", "expired"],
  confirmed: ["cancelled", "refund_pending"],
  refund_pending: ["refunded"],
  cancelled: [],
  expired: [],
  refunded: [],
};

export type PaymentChoice = "deposit" | "full";

/**
 * A reservation may be confirmed with a balance still due at the
 * property when its frozen policy is offline pay-at-property, or when a
 * deposit policy's required deposit has been settled in full. Full
 * prepay still requires the whole total. The policy and deposit are read
 * from the reservation snapshot/price, never from the live rate plan, so
 * editing a plan cannot retroactively open confirmation.
 */
export function confirmWithBalanceAllowed(
  source: string | null | undefined,
  paymentPolicy: string | null | undefined,
  paidMinor = 0,
  depositMinor = 0,
): boolean {
  if (source === "staff" && paymentPolicy === "pay_at_property") return true;
  return (
    paymentPolicy === "deposit" &&
    Number.isSafeInteger(paidMinor) &&
    Number.isSafeInteger(depositMinor) &&
    depositMinor > 0 &&
    paidMinor >= depositMinor
  );
}

/**
 * Instinct #98: how long an offline reservation may stay pending before
 * it expires and frees its room. Configurable in booking settings
 * (Rates & policies), bounded like the awaiting-payment deadline. The
 * 24-hour default matches that existing deadline; the checkout
 * hold_minutes setting is a separate short policy and is not reused.
 */
export const DEFAULT_OFFLINE_PENDING_HOLD_HOURS = 24;
export const OFFLINE_PENDING_HOLD_HOURS_MIN = 1;
export const OFFLINE_PENDING_HOLD_HOURS_MAX = 168;

export function offlinePendingHoldHours(value: unknown): number {
  const hours = Number(value);
  return Number.isInteger(hours) &&
    hours >= OFFLINE_PENDING_HOLD_HOURS_MIN &&
    hours <= OFFLINE_PENDING_HOLD_HOURS_MAX
    ? hours
    : DEFAULT_OFFLINE_PENDING_HOLD_HOURS;
}

export interface StayInput {
  categoryId: string;
  ratePlanId: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
  /** Customer's explicit due-now choice; absent keeps legacy plan terms. */
  paymentChoice?: PaymentChoice | undefined;
}

export interface GuestInput {
  name: string;
  email: string;
  phone: string;
  country: string;
  nationality?: string;
  arrivalTime: string;
  requests: string;
}

export interface NightlyRate {
  date: string;
  /** Payable rate for one room for the night, after any category discount. */
  rateMinor: number;
  /** Payable total for all selected rooms/guests this night. */
  totalRateMinor?: number;
  originalTotalRateMinor?: number;
  guestsPerRoom?: number[];
  /** Undiscounted rate; present only on nights a discount reduced. */
  originalRateMinor?: number;
  discountPercent?: number;
}

export interface PriceBreakdown {
  currency: "USD";
  pricingMode?: "room" | "per_person";
  perPersonRateMinor?: number;
  occupancyRates?: Partial<Record<"1" | "2" | "3", number>>;
  guests?: number;
  rooms?: number;
  guestsPerRoom?: number[];
  nightly: NightlyRate[];
  /** Subtotal before the category discount; equals subtotalMinor + discountMinor. */
  originalSubtotalMinor?: number;
  discountMinor?: number;
  discountPercent?: number;
  discountStartDate?: string;
  discountEndDate?: string;
  subtotalMinor: number;
  taxPercent: number;
  taxMinor: number;
  feesMinor: number;
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
}

export interface SeasonalRate {
  start: string;
  end: string;
  nightlyRateMinor: number;
  perPersonRateMinor?: number;
  occupancyRates?: Partial<Record<"1" | "2" | "3", number>>;
  label?: string;
}

// --- Date helpers (UTC, date-only) -------------------------------------------

const DAY_MS = 86_400_000;

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const a = new Date(`${checkIn}T00:00:00Z`).getTime();
  const b = new Date(`${checkOut}T00:00:00Z`).getTime();
  return Math.round((b - a) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Hotel business date in Africa/Cairo (name kept for existing callers). */
export function todayUtc(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function eachNight(checkIn: string, checkOut: string): string[] {
  const nights = nightsBetween(checkIn, checkOut);
  return Array.from({ length: nights }, (_, i) => addDays(checkIn, i));
}

// --- Pricing (port of the frontend quote engine; browser prices untrusted) --

export interface CategoryRow {
  id: string;
  name: unknown;
  max_occupancy: number;
  min_occupancy?: number;
  deposit_percent?: string;
  discount_percent?: string;
  discount_start_date?: string | Date | null;
  discount_end_date?: string | Date | null;
  active: boolean;
  is_test?: boolean;
}

export interface RatePlanRow {
  id: string;
  category_id: string;
  name: unknown;
  nightly_rate_minor: string;
  pricing_mode?: string;
  per_person_rate_minor?: string;
  occupancy_rates?: unknown;
  cancellation: string;
  payment: string;
  deposit_percent: string;
  min_nights: number;
  max_nights: number;
  seasonal_rates: unknown;
  active: boolean;
  is_test?: boolean;
}

export interface BookingSettingsRow {
  tax_percent: string;
  service_fee_minor: string;
  hold_minutes: number;
  offline_pending_hold_hours?: number;
  check_in_time: string;
  check_out_time: string;
  contact_email: string;
  contact_phone: string;
}

function parseSeasonalRates(raw: unknown): SeasonalRate[] {
  if (!Array.isArray(raw) || raw.length > 50) fail(409, "rate_unavailable");
  const seasons: SeasonalRate[] = [];
  for (const entry of raw as unknown[]) {
    const s = entry as Partial<SeasonalRate> | null;
    if (
      !s ||
      typeof s.start !== "string" ||
      typeof s.end !== "string" ||
      !isIsoDate(s.start) ||
      !isIsoDate(s.end) ||
      s.end <= s.start ||
      !Number.isSafeInteger(s.nightlyRateMinor) ||
      (s.nightlyRateMinor as number) <= 0
    ) {
      fail(409, "rate_unavailable");
    }
    if (
      !s ||
      (s.perPersonRateMinor !== undefined &&
        (!Number.isSafeInteger(s.perPersonRateMinor) || s.perPersonRateMinor < 0)) ||
      (s.occupancyRates !== undefined && !validOccupancyRates(s.occupancyRates))
    ) {
      fail(409, "rate_unavailable");
    }
    seasons.push(s as SeasonalRate);
  }
  for (let i = 0; i < seasons.length; i++) {
    for (let j = i + 1; j < seasons.length; j++) {
      const a = seasons[i] as SeasonalRate;
      const b = seasons[j] as SeasonalRate;
      if (a.start < b.end && b.start < a.end) fail(409, "rate_unavailable");
    }
  }
  return seasons;
}

/** Stored date columns arrive as Date objects or ISO strings. */
function dateOnly(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

export function minOccupancyFor(
  category: Pick<CategoryRow, "max_occupancy" | "min_occupancy" | "name">,
): number {
  if (Number.isInteger(category.min_occupancy) && (category.min_occupancy as number) >= 1) {
    return category.min_occupancy as number;
  }
  const en =
    category.name && typeof category.name === "object"
      ? String((category.name as Record<string, unknown>).en ?? "")
          .trim()
          .toLowerCase()
      : "";
  return en === "triple" || category.max_occupancy === 3 ? 2 : 1;
}

export function guestsPerRoomDistribution(
  guests: number,
  rooms: number,
  minOccupancy: number,
  maxOccupancy: number,
): number[] | null {
  if (
    !Number.isInteger(guests) ||
    !Number.isInteger(rooms) ||
    rooms < 1 ||
    guests < minOccupancy * rooms ||
    guests > maxOccupancy * rooms
  ) {
    return null;
  }
  const base = Math.floor(guests / rooms);
  const remainder = guests % rooms;
  const distribution = Array.from({ length: rooms }, (_, i) => base + (i < remainder ? 1 : 0));
  return distribution.every((n) => n >= minOccupancy && n <= maxOccupancy) ? distribution : null;
}

function validOccupancyRates(value: unknown): value is Partial<Record<"1" | "2" | "3", number>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value as Record<string, unknown>).every(
    ([key, rate]) =>
      ["1", "2", "3"].includes(key) && Number.isSafeInteger(rate) && (rate as number) >= 0,
  );
}

function occupancyRatesOf(value: unknown): Partial<Record<"1" | "2" | "3", number>> {
  return validOccupancyRates(value) ? value : {};
}

/**
 * Pure quote: same rules and rounding as the previous pricing engine.
 * Throws BookingError with the old error codes (invalid_dates, stay_length,
 * invalid_rooms, occupancy, rate_unavailable).
 */
export function quotePrice(
  category: CategoryRow,
  plan: RatePlanRow,
  settings: BookingSettingsRow,
  stay: StayInput,
  today = todayUtc(),
): PriceBreakdown {
  if (!isIsoDate(stay.checkIn) || !isIsoDate(stay.checkOut) || stay.checkOut <= stay.checkIn) {
    fail(400, "invalid_dates");
  }
  if (stay.checkIn < today) fail(400, "invalid_dates");
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  if (nights < 1 || nights > 60) fail(400, "invalid_dates");
  if (nights < plan.min_nights || nights > plan.max_nights) fail(409, "stay_length");
  if (!Number.isInteger(stay.rooms) || stay.rooms < 1 || stay.rooms > 10) {
    fail(400, "invalid_rooms");
  }
  const guests = stay.adults + stay.children;
  const guestsPerRoom = guestsPerRoomDistribution(
    guests,
    stay.rooms,
    minOccupancyFor(category),
    category.max_occupancy,
  );
  if (
    !Number.isInteger(stay.adults) ||
    !Number.isInteger(stay.children) ||
    stay.adults < 1 ||
    stay.children < 0 ||
    !guestsPerRoom
  ) {
    fail(409, "occupancy");
  }
  const nightlyRateMinor = Number(plan.nightly_rate_minor);
  const roomDistribution = guestsPerRoom as number[];
  const pricingMode = plan.pricing_mode === "per_person" ? "per_person" : "room";
  const perPersonRateMinor = Number(plan.per_person_rate_minor ?? 0);
  const occupancyRates = occupancyRatesOf(plan.occupancy_rates);
  const taxPercent = Number(settings.tax_percent);
  const serviceFeeMinor = Number(settings.service_fee_minor);
  const roomDepositPercent = Number(category.deposit_percent ?? 0);
  const discountPercent = Number(category.discount_percent ?? 0);
  const discountStart = dateOnly(category.discount_start_date);
  const discountEnd = dateOnly(category.discount_end_date);
  const depositPercent = roomDepositPercent > 0 ? roomDepositPercent : Number(plan.deposit_percent);
  if (
    plan.category_id !== category.id ||
    !Number.isSafeInteger(nightlyRateMinor) ||
    nightlyRateMinor < 0 ||
    !Number.isSafeInteger(perPersonRateMinor) ||
    perPersonRateMinor < 0 ||
    (nightlyRateMinor <= 0 &&
      perPersonRateMinor <= 0 &&
      !Object.values(occupancyRates).some((rate) => (rate ?? 0) > 0)) ||
    (pricingMode === "per_person" &&
      perPersonRateMinor <= 0 &&
      !Object.values(occupancyRates).some((rate) => (rate ?? 0) > 0)) ||
    !Number.isFinite(taxPercent) ||
    taxPercent < 0 ||
    taxPercent > 100 ||
    !Number.isSafeInteger(serviceFeeMinor) ||
    serviceFeeMinor < 0 ||
    !Number.isFinite(roomDepositPercent) ||
    roomDepositPercent < 0 ||
    roomDepositPercent > 100 ||
    !Number.isFinite(discountPercent) ||
    discountPercent < 0 ||
    discountPercent > 100 ||
    (discountPercent > 0 &&
      (!discountStart ||
        !discountEnd ||
        !isIsoDate(discountStart) ||
        !isIsoDate(discountEnd) ||
        discountEnd < discountStart)) ||
    !["pay_at_property", "deposit", "full_prepay"].includes(plan.payment) ||
    ((plan.payment === "deposit" || stay.paymentChoice === "deposit") &&
      (!Number.isFinite(depositPercent) || depositPercent <= 0 || depositPercent > 100))
  ) {
    fail(409, "rate_unavailable");
  }
  const seasons = parseSeasonalRates(plan.seasonal_rates);
  // Category discount window is inclusive on both exact dates: a night is
  // discounted only when its own date lies inside the window, so a stay
  // straddling the boundary pays full price outside it.
  const roomRateFor = (season: SeasonalRate | undefined, occupancy: number): number => {
    const seasonalOccupancy = season?.occupancyRates?.[String(occupancy) as "1" | "2" | "3"];
    if (seasonalOccupancy && seasonalOccupancy > 0) return seasonalOccupancy;
    // A season covering the night wins over the base occupancy table so a
    // dashboard seasonal price raises Eid/season booking prices.
    if (season) {
      if (season.perPersonRateMinor && season.perPersonRateMinor > 0)
        return season.perPersonRateMinor * occupancy;
      if (season.nightlyRateMinor > 0) return season.nightlyRateMinor;
    }
    const explicit = occupancyRates[String(occupancy) as "1" | "2" | "3"];
    if (explicit && explicit > 0) return explicit;
    if (pricingMode === "per_person") {
      const seasonalPerPerson = season?.perPersonRateMinor;
      const perPerson =
        seasonalPerPerson && seasonalPerPerson > 0
          ? seasonalPerPerson
          : season && season.nightlyRateMinor > 0 && perPersonRateMinor <= 0
            ? season.nightlyRateMinor
            : perPersonRateMinor;
      return perPerson * occupancy;
    }
    return season ? season.nightlyRateMinor : nightlyRateMinor;
  };
  const nightly: NightlyRate[] = eachNight(stay.checkIn, stay.checkOut).map((date) => {
    const season = seasons.find((s) => s.start <= date && date < s.end);
    const originalRoomRates = roomDistribution.map((occupancy) => roomRateFor(season, occupancy));
    if (originalRoomRates.some((rate) => !Number.isSafeInteger(rate) || rate <= 0)) {
      fail(409, "rate_unavailable");
    }
    const originalTotalRateMinor = originalRoomRates.reduce((sum, rate) => sum + rate, 0);
    const discounted =
      discountPercent > 0 &&
      discountStart !== null &&
      discountEnd !== null &&
      discountStart <= date &&
      date <= discountEnd;
    const totalRateMinor = discounted
      ? Math.round((originalTotalRateMinor * (100 - discountPercent)) / 100)
      : originalTotalRateMinor;
    const rateMinor = Math.round(totalRateMinor / stay.rooms);
    if (!discounted) {
      return { date, rateMinor, totalRateMinor, guestsPerRoom: roomDistribution };
    }
    return {
      date,
      rateMinor,
      totalRateMinor,
      originalRateMinor: Math.round(originalTotalRateMinor / stay.rooms),
      originalTotalRateMinor,
      guestsPerRoom: roomDistribution,
      discountPercent,
    };
  });
  const originalSubtotalMinor = nightly.reduce(
    (sum, n) => sum + (n.originalTotalRateMinor ?? n.totalRateMinor ?? n.rateMinor * stay.rooms),
    0,
  );
  const subtotalMinor = nightly.reduce(
    (sum, n) => sum + (n.totalRateMinor ?? n.rateMinor * stay.rooms),
    0,
  );
  const discountMinor = originalSubtotalMinor - subtotalMinor;
  const taxMinor = Math.round((subtotalMinor * taxPercent) / 100);
  const feesMinor = serviceFeeMinor * stay.rooms;
  const totalMinor = subtotalMinor + taxMinor + feesMinor;
  const depositMinor =
    stay.paymentChoice === "full"
      ? totalMinor
      : stay.paymentChoice === "deposit"
        ? Math.round((totalMinor * depositPercent) / 100)
        : plan.payment === "full_prepay"
          ? totalMinor
          : plan.payment === "deposit"
            ? Math.round((totalMinor * depositPercent) / 100)
            : 0;
  if (
    ![subtotalMinor, taxMinor, feesMinor, totalMinor, depositMinor].every(Number.isSafeInteger) ||
    totalMinor <= 0 ||
    ((plan.payment === "deposit" || stay.paymentChoice === "deposit") && depositMinor <= 0)
  ) {
    fail(409, "rate_unavailable");
  }
  return {
    currency: "USD",
    pricingMode,
    perPersonRateMinor,
    occupancyRates,
    guests,
    rooms: stay.rooms,
    guestsPerRoom: roomDistribution,
    nightly,
    ...(discountMinor > 0
      ? {
          originalSubtotalMinor,
          discountMinor,
          discountPercent,
          discountStartDate: discountStart as string,
          discountEndDate: discountEnd as string,
        }
      : {}),
    subtotalMinor,
    taxPercent,
    taxMinor,
    feesMinor,
    totalMinor,
    depositMinor,
    balanceMinor: totalMinor - depositMinor,
  };
}

export function effectiveDepositPercent(category: CategoryRow, plan: RatePlanRow): number {
  const room = Number(category.deposit_percent ?? 0);
  return room > 0 ? room : Number(plan.deposit_percent);
}

/** Discount terms frozen into hold/reservation snapshots when applied. */
export function snapshotDiscount(price: PriceBreakdown): {
  discountPercent?: number;
  discountStartDate?: string;
  discountEndDate?: string;
} {
  if (!price.discountMinor || price.discountMinor <= 0) return {};
  return {
    ...(price.discountPercent !== undefined ? { discountPercent: price.discountPercent } : {}),
    ...(price.discountStartDate ? { discountStartDate: price.discountStartDate } : {}),
    ...(price.discountEndDate ? { discountEndDate: price.discountEndDate } : {}),
  };
}

export function snapshotPayment(
  plan: RatePlanRow,
  paymentChoice?: PaymentChoice,
): "pay_at_property" | "deposit" | "full_prepay" {
  if (paymentChoice === "deposit") return "deposit";
  if (paymentChoice === "full") return "full_prepay";
  return plan.payment as "pay_at_property" | "deposit" | "full_prepay";
}

type DbLike = Pool | PoolClient;

export interface QuotedStay {
  category: CategoryRow;
  plan: RatePlanRow;
  settings: BookingSettingsRow;
  price: PriceBreakdown;
}

/**
 * Load category/plan/settings and price the stay from database rows only.
 * With lock=true the rows are taken FOR SHARE so a concurrent rate edit
 * cannot change the price mid-transaction.
 *
 * Test rows (is_test, 0032) are refused by default: public quote, hold
 * and website booking all price through here, so test inventory cannot
 * be sold by calling the API directly. Staff offline bookings and
 * rescheduling an existing reservation pass includeTestData, because
 * dashboard testing on test rows is exactly what the flag exists for.
 */
export async function quoteStay(
  db: DbLike,
  stay: StayInput,
  options: {
    lock?: boolean;
    includeInactiveRate?: boolean;
    includeInactiveCategory?: boolean;
    includeTestData?: boolean;
    publicOnly?: boolean;
  } = {},
): Promise<QuotedStay> {
  const lock = options.lock ? " FOR SHARE" : "";
  const testFilter = options.includeTestData ? "" : " AND is_test = false";
  const category = await db.query<CategoryRow>(
    `SELECT id, name, max_occupancy, min_occupancy, deposit_percent::text,
              discount_percent::text, discount_start_date, discount_end_date, active, is_test
         FROM room_categories
      WHERE id = $1 ${options.includeInactiveCategory ? "" : "AND active = true"}${testFilter}${lock}`,
    [stay.categoryId],
  );
  if (!category.rows[0]) fail(409, "category_unavailable");
  // Public paths never sell test-marked inventory, even by direct id;
  // staff offline bookings and reschedules keep working on real rows.
  if (options.publicOnly && isTestMarkedName(category.rows[0]?.name)) {
    fail(409, "category_unavailable");
  }
  const plan = await db.query<RatePlanRow>(
    `SELECT id, category_id, name, nightly_rate_minor::text, pricing_mode,
            per_person_rate_minor::text, occupancy_rates, cancellation, payment,
            deposit_percent::text, min_nights, max_nights, seasonal_rates, active, is_test
       FROM rate_plans
      WHERE id = $1 AND category_id = $2 ${options.includeInactiveRate ? "" : "AND active = true"}${testFilter}${lock}`,
    [stay.ratePlanId, stay.categoryId],
  );
  if (!plan.rows[0]) fail(409, "rate_unavailable");
  if (options.publicOnly && isTestMarkedName(plan.rows[0]?.name)) {
    fail(409, "rate_unavailable");
  }
  const settings = await db.query<BookingSettingsRow>(
    `SELECT tax_percent::text, service_fee_minor::text, hold_minutes,
            offline_pending_hold_hours,
            check_in_time, check_out_time, contact_email, contact_phone
       FROM booking_settings WHERE id = true${lock}`,
  );
  if (!settings.rows[0]) fail(503, "booking_not_configured");
  const categoryRow = category.rows[0] as CategoryRow;
  const planRow = plan.rows[0] as RatePlanRow;
  const settingsRow = settings.rows[0] as BookingSettingsRow;
  return {
    category: categoryRow,
    plan: planRow,
    settings: settingsRow,
    price: quotePrice(categoryRow, planRow, settingsRow, stay),
  };
}

// --- Availability --------------------------------------------------------------

export interface NightAvailability {
  date: string;
  availableRooms: number;
}

export interface CategoryAvailability {
  categoryId: string;
  nights: NightAvailability[];
}

/**
 * Widest range the public availability endpoint serves: the visitor
 * booking horizon is 365 nights from today, and 366 leaves one night of
 * slack for a check-in on the horizon's last day. The cap bounds the
 * response (categories x nights) and the query below.
 */
export const PUBLIC_AVAILABILITY_MAX_NIGHTS = 366;

/**
 * One set-based availability query for one category or for every active
 * category at once. Per night: active in-service physical rooms minus
 * blocking reservations, minus unexpired active holds, minus distinct
 * sellable rooms closed by inventory blocks, plus the overlap correction
 * for a room that is both blocked and assigned to a blocking reservation
 * (consumed once, not twice; assert_available rule). Counts only; never
 * guest data.
 *
 * Each source table is scanned once for rows overlapping the requested
 * window and joined to the generated nights, instead of correlated
 * subqueries per night per category, so a 366-night public read stays one
 * bounded query. `publicOnly` restricts to active, non-test categories (optionally
 * one of them, capped like the other public projections); without it the
 * single named category is reported even if inactive or unknown, which
 * internal callers (quote, holds, reschedule) rely on. The exclude options
 * drop one hold and/or one reservation from the counts for those callers.
 */
async function availabilityRows(
  db: DbLike,
  input: {
    categoryId: string | null;
    from: string;
    to: string;
    publicOnly: boolean;
    categoryLimit: number;
    excludeHoldId?: string | undefined;
    excludeReservationId?: string | undefined;
  },
): Promise<Array<{ category_id: string; date: string; available: number }>> {
  const result = await db.query<{ category_id: string; date: string; available: number }>(
    `WITH nights AS (
       SELECT generate_series($2::date, $3::date - 1, interval '1 day')::date AS night
     ),
     categories AS (
       SELECT id, sort_order FROM (
         SELECT id, sort_order FROM room_categories
          WHERE $6::boolean AND active = true AND archived = false AND is_test = false
            AND ($1::text IS NULL OR id = $1)
          ORDER BY sort_order, id
          LIMIT $7
       ) active_categories
       UNION ALL
       SELECT $1::text, 0 WHERE NOT $6::boolean
     ),
     sellable AS (
       SELECT pr.id, pr.category_id FROM physical_rooms pr
         JOIN categories c ON c.id = pr.category_id
        WHERE pr.active = true AND pr.status = 'in_service'
     ),
     sellable_counts AS (
       SELECT category_id, count(*)::integer AS rooms FROM sellable GROUP BY category_id
     ),
     reservation_nights AS (
       SELECT r.category_id, n.night, sum(r.rooms)::integer AS rooms
         FROM reservations r
         JOIN categories c ON c.id = r.category_id
         JOIN nights n ON r.check_in <= n.night AND r.check_out > n.night
        WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed')
          AND r.check_in < $3::date AND r.check_out > $2::date
          AND r.id IS DISTINCT FROM $5
        GROUP BY r.category_id, n.night
     ),
     hold_nights AS (
       SELECT h.category_id, n.night, sum(h.rooms)::integer AS rooms
         FROM inventory_holds h
         JOIN categories c ON c.id = h.category_id
         JOIN nights n ON h.check_in <= n.night AND h.check_out > n.night
        WHERE h.status = 'active' AND h.expires_at > now()
          AND h.check_in < $3::date AND h.check_out > $2::date
          AND h.id IS DISTINCT FROM $4::uuid
        GROUP BY h.category_id, n.night
     ),
     blocked_nights AS (
       SELECT s.category_id, n.night, count(DISTINCT s.id)::integer AS rooms
         FROM inventory_blocks b
         JOIN sellable s ON b.room_id = s.id
              OR (b.scope = 'category' AND b.category_id = s.category_id)
              OR b.scope = 'all'
         JOIN nights n ON b.start_date <= n.night AND b.end_date > n.night
        WHERE b.start_date < $3::date AND b.end_date > $2::date
        GROUP BY s.category_id, n.night
     ),
     overlap_nights AS (
       SELECT r.category_id, n.night, count(DISTINCT r.room_id)::integer AS rooms
         FROM reservations r
         JOIN categories c ON c.id = r.category_id
         JOIN inventory_blocks b ON b.room_id = r.room_id
              OR (b.scope = 'category' AND b.category_id = r.category_id)
              OR b.scope = 'all'
         JOIN nights n ON r.check_in <= n.night AND r.check_out > n.night
                      AND b.start_date <= n.night AND b.end_date > n.night
        WHERE r.room_id IS NOT NULL
          AND r.status IN ('pending', 'awaiting_payment', 'confirmed')
          AND r.check_in < $3::date AND r.check_out > $2::date
          AND b.start_date < $3::date AND b.end_date > $2::date
          AND r.id IS DISTINCT FROM $5
        GROUP BY r.category_id, n.night
     )
     SELECT c.id AS category_id, n.night::text AS date,
            GREATEST(0,
              COALESCE(sc.rooms, 0)
              - COALESCE(rn.rooms, 0)
              - COALESCE(hn.rooms, 0)
              - COALESCE(bn.rooms, 0)
              + COALESCE(ov.rooms, 0)
            )::integer AS available
       FROM categories c
       CROSS JOIN nights n
       LEFT JOIN sellable_counts sc ON sc.category_id = c.id
       LEFT JOIN reservation_nights rn ON rn.category_id = c.id AND rn.night = n.night
       LEFT JOIN hold_nights hn ON hn.category_id = c.id AND hn.night = n.night
       LEFT JOIN blocked_nights bn ON bn.category_id = c.id AND bn.night = n.night
       LEFT JOIN overlap_nights ov ON ov.category_id = c.id AND ov.night = n.night
      ORDER BY c.sort_order, c.id, n.night`,
    [
      input.categoryId,
      input.from,
      input.to,
      input.excludeHoldId ?? null,
      input.excludeReservationId ?? null,
      input.publicOnly,
      input.categoryLimit,
    ],
  );
  return result.rows;
}

/** Per-night sellable rooms for one category (see availabilityRows). */
export async function categoryAvailability(
  db: DbLike,
  categoryId: string,
  checkIn: string,
  checkOut: string,
  options: { excludeHoldId?: string; excludeReservationId?: string } = {},
): Promise<NightAvailability[]> {
  const rows = await availabilityRows(db, {
    categoryId,
    from: checkIn,
    to: checkOut,
    publicOnly: false,
    categoryLimit: 1,
    excludeHoldId: options.excludeHoldId,
    excludeReservationId: options.excludeReservationId,
  });
  return rows.map((row) => ({ date: row.date, availableRooms: row.available }));
}

/**
 * Per-night sellable rooms for every active, non-test category (or one
 * such category) in a single query, for the public availability endpoint.
 * `categoryLimit` bounds the all-categories response the same way the
 * other public projections are bounded.
 */
export async function publicAvailability(
  db: DbLike,
  from: string,
  to: string,
  categoryId: string | null,
  categoryLimit: number,
): Promise<CategoryAvailability[]> {
  const rows = await availabilityRows(db, {
    categoryId,
    from,
    to,
    publicOnly: true,
    categoryLimit,
  });
  const byCategory = new Map<string, NightAvailability[]>();
  for (const row of rows) {
    const nights = byCategory.get(row.category_id) ?? [];
    nights.push({ date: row.date, availableRooms: row.available });
    byCategory.set(row.category_id, nights);
  }
  return [...byCategory.entries()].map(([id, nights]) => ({ categoryId: id, nights }));
}

/** Minimum available rooms across the stay; the number that can still be sold. */
export async function availableRoomsForStay(
  db: DbLike,
  categoryId: string,
  checkIn: string,
  checkOut: string,
  options: { excludeHoldId?: string; excludeReservationId?: string } = {},
): Promise<number> {
  const nights = await categoryAvailability(db, categoryId, checkIn, checkOut, options);
  if (!nights.length) return 0;
  return Math.min(...nights.map((n) => n.availableRooms));
}

async function assertRoomAvailable(
  client: DbLike,
  categoryId: string,
  roomId: string,
  checkIn: string,
  checkOut: string,
  excludeReservationId?: string,
): Promise<void> {
  const room = await client.query(
    `SELECT 1 FROM physical_rooms
      WHERE id = $1 AND category_id = $2 AND active = true AND status = 'in_service'`,
    [roomId, categoryId],
  );
  if (!room.rowCount) fail(409, "room_unavailable");
  const conflict = await client.query(
    `SELECT 1 FROM inventory_blocks
      WHERE (room_id = $1
             OR (scope = 'category' AND category_id = $5)
             OR scope = 'all')
        AND start_date < $3::date AND $2::date < end_date
     UNION ALL
     SELECT 1 FROM reservations r
      WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed')
        AND r.check_in < $3::date AND $2::date < r.check_out
        AND r.id IS DISTINCT FROM $4
        AND (
          r.room_id = $1
          OR EXISTS (
            SELECT 1 FROM reservation_room_assignments a
             WHERE a.reservation_id = r.id AND a.room_id = $1
          )
        )
     UNION ALL
     SELECT 1 FROM inventory_holds h
       JOIN inventory_hold_room_assignments a ON a.hold_id = h.id
      WHERE a.room_id = $1 AND h.status = 'active' AND h.expires_at > now()
        AND h.check_in < $3::date AND $2::date < h.check_out
     LIMIT 1`,
    [roomId, checkIn, checkOut, excludeReservationId ?? null, categoryId],
  );
  if (conflict.rowCount) fail(409, "room_unavailable");
}

export interface ExactRoom {
  id: string;
  label: string;
}

/**
 * Pick specific rooms that are free for the whole stay. Category-count
 * availability alone can be satisfied by different rooms on different
 * nights; a customer booking must bind the same physical room(s) from
 * creation through check-in, so fragmentation is a sold-out result.
 * Callers hold the category advisory lock, serializing assignment.
 */
async function selectExactRooms(
  client: DbLike,
  input: StayInput,
  options: { excludeHoldId?: string; preferredRoomId?: string | null } = {},
): Promise<ExactRoom[]> {
  const result = await client.query<ExactRoom>(
    `SELECT pr.id, pr.label
       FROM physical_rooms pr
      WHERE pr.category_id = $1 AND pr.active = true AND pr.status = 'in_service'
        AND NOT EXISTS (
          SELECT 1 FROM inventory_blocks b
           WHERE (b.room_id = pr.id
                  OR (b.scope = 'category' AND b.category_id = pr.category_id)
                  OR b.scope = 'all')
             AND b.start_date < $3::date AND $2::date < b.end_date
        )
        AND NOT EXISTS (
          SELECT 1 FROM reservations r
           WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed')
             AND r.check_in < $3::date AND $2::date < r.check_out
             AND (
               r.room_id = pr.id
               OR EXISTS (
                 SELECT 1 FROM reservation_room_assignments a
                  WHERE a.reservation_id = r.id AND a.room_id = pr.id
               )
             )
        )
        AND NOT EXISTS (
          SELECT 1 FROM inventory_holds h
           JOIN inventory_hold_room_assignments a ON a.hold_id = h.id
           WHERE a.room_id = pr.id AND h.status = 'active' AND h.expires_at > now()
             AND h.check_in < $3::date AND $2::date < h.check_out
             AND h.id IS DISTINCT FROM $4
        )
      ORDER BY CASE WHEN pr.id = $5 THEN 0 ELSE 1 END, pr.label, pr.id
      LIMIT $6`,
    [
      input.categoryId,
      input.checkIn,
      input.checkOut,
      options.excludeHoldId ?? null,
      options.preferredRoomId ?? null,
      input.rooms,
    ],
  );
  if (result.rows.length < input.rooms) fail(409, "sold_out");
  if (options.preferredRoomId && !result.rows.some((room) => room.id === options.preferredRoomId)) {
    fail(409, "room_unavailable");
  }
  return result.rows;
}

async function assignedRoomsForHold(client: DbLike, holdId: string): Promise<ExactRoom[]> {
  const result = await client.query<ExactRoom>(
    `SELECT pr.id, pr.label
       FROM inventory_hold_room_assignments a
       JOIN physical_rooms pr ON pr.id = a.room_id
      WHERE a.hold_id = $1
      ORDER BY pr.label, pr.id`,
    [holdId],
  );
  return result.rows;
}

async function assignedRoomsForReservation(
  client: DbLike,
  reservationId: string,
): Promise<ExactRoom[]> {
  const result = await client.query<ExactRoom>(
    `SELECT pr.id, pr.label
       FROM reservation_room_assignments a
       JOIN physical_rooms pr ON pr.id = a.room_id
      WHERE a.reservation_id = $1
      ORDER BY pr.label, pr.id`,
    [reservationId],
  );
  return result.rows;
}

// --- Idempotency fingerprints --------------------------------------------------

/** Stable SHA-256 over the normalized payload; key order is fixed by construction. */
export function requestFingerprint(payload: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/**
 * Hold tokens are HMACs of the idempotency key and payload fingerprint, so
 * an idempotent replay returns the same token while the database only ever
 * stores its hash. Rotating BETTER_AUTH_SECRET invalidates outstanding hold
 * tokens; holds live at most hold_minutes, so the blast radius is one
 * checkout window.
 */
export function holdToken(secret: string, clientRequestId: string, fingerprint: string): string {
  return createHmac("sha256", secret)
    .update(`inventory-hold:${clientRequestId}:${fingerprint}`)
    .digest("base64url");
}

// --- Email outbox (transactional; delivery is a separate worker) --------------

export interface ReservationEmailFacts {
  id: string;
  reference: string;
  guestName: string;
  guestEmail: string;
  roomName: unknown;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  status: string;
  totalMinor: unknown;
  currency: string;
  source: string;
  language?: string;
  /** Set only for dates_changed intents (old stay the guest was told). */
  oldCheckIn?: string;
  oldCheckOut?: string;
  oldTotalMinor?: unknown;
  price?: unknown;
  ratePlanSnapshot?: unknown;
  checkInTime?: string;
  checkOutTime?: string;
  contactEmail?: string;
  contactPhone?: string;
  paymentId?: string;
  paidMinor?: unknown;
  paidCurrency?: string;
}

/**
 * Enqueue guest/staff notification intents in the caller's transaction,
 * mirroring the old enqueue_reservation_email trigger (same kinds, dedupe
 * keys, and payload fields). Booking writes never depend on delivery.
 */
export async function enqueueReservationEmails(
  client: PoolClient,
  kind:
    | "request_received"
    | "confirmed"
    | "cancelled"
    | "rejected"
    | "dates_changed"
    | "payment_received",
  facts: ReservationEmailFacts,
  options: { staffAlert?: boolean } = {},
): Promise<void> {
  // dates_changed can legitimately recur (A->B->A->B), so each applied
  // reschedule mints its own dedupe key; the same-dates no-op in
  // rescheduleReservation is what makes a client retry safe.
  const dedupeKey =
    kind === "cancelled" || kind === "rejected"
      ? `${facts.id}:cancelled`
      : kind === "dates_changed"
        ? `${facts.id}:dates:${randomUUID()}`
        : kind === "payment_received"
          ? `${facts.id}:payment_received:${facts.paymentId ?? "unknown"}`
          : `${facts.id}:${kind}`;
  const payload = {
    reference: facts.reference,
    guest_name: facts.guestName,
    room_name: facts.roomName,
    check_in: facts.checkIn,
    check_out: facts.checkOut,
    nights: facts.nights,
    adults: facts.adults,
    children: facts.children,
    rooms: facts.rooms,
    status: facts.status,
    locale: facts.language ?? "en",
    total_minor: facts.totalMinor,
    currency: facts.currency,
    guest_email: facts.guestEmail,
    price: facts.price ?? null,
    rate_plan_snapshot: facts.ratePlanSnapshot ?? null,
    check_in_time: facts.checkInTime ?? "",
    check_out_time: facts.checkOutTime ?? "",
    contact_email: facts.contactEmail ?? "",
    contact_phone: facts.contactPhone ?? "",
    payment_id: facts.paymentId ?? null,
    paid_minor: facts.paidMinor ?? null,
    paid_currency: facts.paidCurrency ?? facts.currency,
    ...(kind === "dates_changed"
      ? {
          old_check_in: facts.oldCheckIn ?? null,
          old_check_out: facts.oldCheckOut ?? null,
          old_total_minor: facts.oldTotalMinor ?? null,
        }
      : {}),
  };
  if (facts.guestEmail) {
    await client.query(
      `INSERT INTO email_outbox (reservation_id, kind, dedupe_key, to_email, payload)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (dedupe_key) DO NOTHING`,
      [facts.id, kind, dedupeKey, facts.guestEmail, JSON.stringify(payload)],
    );
  }
  if (options.staffAlert) {
    const settings = await client.query<{ staff_alert_email: string }>(
      `SELECT staff_alert_email FROM notification_settings WHERE id = true`,
    );
    const staffEmail = settings.rows[0]?.staff_alert_email ?? "";
    if (staffEmail) {
      await client.query(
        `INSERT INTO email_outbox (reservation_id, kind, dedupe_key, to_email, payload)
         VALUES ($1, 'staff_new_booking', $2, $3, $4) ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          facts.id,
          `${facts.id}:staff_new_booking`,
          staffEmail,
          JSON.stringify({ ...payload, source: facts.source }),
        ],
      );
    }
  }
}

/**
 * Expire reservations whose deadline passed: unpaid Tab/manual-payment
 * reservations in awaiting_payment, and offline (staff) reservations still
 * pending past their temporary-hold deadline (Instinct #98). Each row is
 * locked and rechecked; confirmed or sufficiently paid reservations are
 * never expired, so money already settled to the policy target is never
 * auto-cancelled. Expiring frees the exact room for availability again.
 * Bounded for maintenance ticks.
 */
export async function expireAwaitingPaymentReservations(pool: Pool, limit = 100): Promise<number> {
  const bounded = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const due = await client.query<{
      id: string;
      reference: string;
      category_id: string;
      check_in: string;
      check_out: string;
      nights: number;
      rooms: number;
      adults: number;
      children: number;
      guest_name: string;
      guest_email: string | null;
      guest_language: string;
      price: { totalMinor?: unknown; depositMinor?: unknown; currency?: string };
      rate_plan_snapshot: unknown;
      source: string;
      status: string;
      payment_due_at: Date;
    }>(
      `SELECT id, reference, category_id, check_in::text AS check_in,
              check_out::text AS check_out, nights, rooms, adults, children,
              guest_name, guest_email, guest_language, price,
              rate_plan_snapshot, source, status, payment_due_at
         FROM reservations
        WHERE payment_due_at IS NOT NULL
          AND payment_due_at < now()
          AND (status = 'awaiting_payment'
               OR (status = 'pending' AND source = 'staff'))
        ORDER BY payment_due_at, id
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      [bounded],
    );
    let expired = 0;
    for (const row of due.rows) {
      const settled = await client.query<{ net: string }>(
        `SELECT COALESCE(sum(CASE
                  WHEN kind = 'payment' AND status = 'succeeded' THEN base_amount_minor
                  WHEN kind = 'refund' AND status IN ('refund_pending','refund_completed')
                    THEN -base_amount_minor ELSE 0 END), 0)::text AS net
           FROM payments WHERE reservation_id = $1`,
        [row.id],
      );
      const deposit = Number(row.price?.depositMinor ?? 0);
      const total = Number(row.price?.totalMinor ?? 0);
      const dueMinor = deposit > 0 ? deposit : total;
      if (dueMinor > 0 && Number(settled.rows[0]?.net ?? 0) >= dueMinor) continue;
      const offlineHold = row.status === "pending";
      const updated = await client.query(
        `UPDATE reservations
            SET status = 'expired', payment_due_at = NULL, updated_at = now()
          WHERE id = $1 AND status = $2
            AND payment_due_at IS NOT NULL AND payment_due_at < now()`,
        [row.id, row.status],
      );
      if (!updated.rowCount) continue;
      expired += 1;
      await audit(
        client,
        "maintenance-worker",
        offlineHold ? "reservation.offline_hold_expired" : "reservation.payment_deadline_expired",
        row.id,
        {
          from: row.status,
          to: "expired",
          source: row.source,
          paymentDueAt: Number.isNaN(new Date(row.payment_due_at).getTime())
            ? null
            : new Date(row.payment_due_at).toISOString(),
          outstandingMinor: Math.max(0, total - Number(settled.rows[0]?.net ?? 0)),
        },
      );
      const category = await client.query<{ name: unknown }>(
        `SELECT name FROM room_categories WHERE id = $1`,
        [row.category_id],
      );
      await enqueueReservationEmails(client, "cancelled", {
        id: row.id,
        reference: row.reference,
        guestName: row.guest_name,
        guestEmail: row.guest_email ?? "",
        roomName: category.rows[0]?.name ?? {},
        checkIn: row.check_in,
        checkOut: row.check_out,
        nights: row.nights,
        adults: row.adults,
        children: row.children,
        rooms: row.rooms,
        status: "expired",
        totalMinor: row.price?.totalMinor ?? null,
        currency: "USD",
        source: row.source,
        language: row.guest_language,
        price: row.price,
        ratePlanSnapshot: row.rate_plan_snapshot,
      });
    }
    await client.query("COMMIT");
    return expired;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// --- Holds ---------------------------------------------------------------------

export interface CreateHoldInput extends StayInput {
  clientRequestId: string;
  guestEmail: string;
  guestUserId: string | null;
}

export interface HoldResult {
  holdId: string;
  holdToken: string;
  expiresAt: string;
  price: PriceBreakdown;
  roomIds: string[];
  roomLabels: string[];
  created: boolean;
}

interface HoldRow {
  id: string;
  status: string;
  expires_at: Date;
  price: PriceBreakdown;
  request_fingerprint: string;
}

const holdFingerprint = (input: CreateHoldInput): string =>
  requestFingerprint({
    kind: "hold",
    categoryId: input.categoryId,
    ratePlanId: input.ratePlanId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    rooms: input.rooms,
    adults: input.adults,
    children: input.children,
    paymentChoice: input.paymentChoice ?? null,
    guestEmail: input.guestEmail,
    guestUserId: input.guestUserId,
  });

/** Replay lookup used before captcha/rate limits; null when no hold exists. */
export async function findHoldReplay(
  pool: Pool,
  secret: string,
  input: CreateHoldInput,
): Promise<HoldResult | null> {
  const fingerprint = holdFingerprint(input);
  const existing = await pool.query<HoldRow>(
    `SELECT id, status, expires_at, price, request_fingerprint
       FROM inventory_holds WHERE client_request_id = $1`,
    [input.clientRequestId],
  );
  const row = existing.rows[0];
  if (!row) return null;
  if (row.request_fingerprint !== fingerprint) fail(409, "idempotency_conflict");
  if (row.status !== "active" || new Date(row.expires_at).getTime() <= Date.now()) {
    fail(409, "hold_no_longer_active");
  }
  const rooms = await assignedRoomsForHold(pool, row.id);
  return {
    holdId: row.id,
    holdToken: holdToken(secret, input.clientRequestId, fingerprint),
    expiresAt: new Date(row.expires_at).toISOString(),
    price: row.price,
    roomIds: rooms.map((room) => room.id),
    roomLabels: rooms.map((room) => room.label),
    created: false,
  };
}

export async function createHold(
  pool: Pool,
  secret: string,
  input: CreateHoldInput,
): Promise<HoldResult> {
  const fingerprint = holdFingerprint(input);
  const token = holdToken(secret, input.clientRequestId, fingerprint);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `hold-request:${input.clientRequestId}`,
    ]);
    const replay = await findHoldReplayInTx(client, secret, input, fingerprint);
    if (replay) {
      await client.query("COMMIT");
      return replay;
    }
    await lockReservationCategory(client, input.categoryId);
    await pruneExpiredHolds(client, input.categoryId);
    const quoted = await quoteStay(client, input, { lock: true, publicOnly: true });
    const available = await availableRoomsForStay(
      client,
      input.categoryId,
      input.checkIn,
      input.checkOut,
    );
    if (available < input.rooms) fail(409, "sold_out");
    const exactRooms = await selectExactRooms(client, input);
    const snapshot = {
      name: quoted.plan.name,
      cancellation: quoted.plan.cancellation,
      payment: snapshotPayment(quoted.plan, input.paymentChoice),
      paymentChoice: input.paymentChoice ?? null,
      depositPercent: effectiveDepositPercent(quoted.category, quoted.plan),
      pricingMode: quoted.price.pricingMode ?? "room",
      perPersonRateMinor: quoted.price.perPersonRateMinor ?? 0,
      occupancyRates: quoted.price.occupancyRates ?? {},
      guestsPerRoom: quoted.price.guestsPerRoom ?? [],
      ...snapshotDiscount(quoted.price),
      categoryId: input.categoryId,
      roomIds: exactRooms.map((room) => room.id),
      roomLabels: exactRooms.map((room) => room.label),
    };
    const inserted = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO inventory_holds
         (category_id, rate_plan_id, check_in, check_out, nights, rooms, adults,
          children, guest_email, guest_user_id, token_hash, client_request_id,
          request_fingerprint, price, rate_plan_snapshot, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
               now() + ($16 || ' minutes')::interval)
       RETURNING id, expires_at`,
      [
        input.categoryId,
        input.ratePlanId,
        input.checkIn,
        input.checkOut,
        nightsBetween(input.checkIn, input.checkOut),
        input.rooms,
        input.adults,
        input.children,
        input.guestEmail,
        input.guestUserId,
        hashToken(token),
        input.clientRequestId,
        fingerprint,
        JSON.stringify(quoted.price),
        JSON.stringify(snapshot),
        String(quoted.settings.hold_minutes),
      ],
    );
    const row = inserted.rows[0] as { id: string; expires_at: Date };
    for (const room of [...exactRooms].sort((a, b) => a.id.localeCompare(b.id))) {
      await client.query(
        `INSERT INTO inventory_hold_room_assignments (hold_id, room_id) VALUES ($1, $2)`,
        [row.id, room.id],
      );
    }
    await audit(client, input.guestUserId, "hold.created", row.id, {
      categoryId: input.categoryId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      rooms: input.rooms,
      roomIds: exactRooms.map((room) => room.id),
      paymentChoice: input.paymentChoice ?? null,
    });
    await client.query("COMMIT");
    return {
      holdId: row.id,
      holdToken: token,
      expiresAt: new Date(row.expires_at).toISOString(),
      price: quoted.price,
      roomIds: exactRooms.map((room) => room.id),
      roomLabels: exactRooms.map((room) => room.label),
      created: true,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    rethrowInventoryConflict(error);
  } finally {
    client.release();
  }
}

async function findHoldReplayInTx(
  client: PoolClient,
  secret: string,
  input: CreateHoldInput,
  fingerprint: string,
): Promise<HoldResult | null> {
  const existing = await client.query<HoldRow>(
    `SELECT id, status, expires_at, price, request_fingerprint
       FROM inventory_holds WHERE client_request_id = $1 FOR UPDATE`,
    [input.clientRequestId],
  );
  const row = existing.rows[0];
  if (!row) return null;
  if (row.request_fingerprint !== fingerprint) fail(409, "idempotency_conflict");
  if (row.status !== "active" || new Date(row.expires_at).getTime() <= Date.now()) {
    fail(409, "hold_no_longer_active");
  }
  const rooms = await assignedRoomsForHold(client, row.id);
  return {
    holdId: row.id,
    holdToken: holdToken(secret, input.clientRequestId, fingerprint),
    expiresAt: new Date(row.expires_at).toISOString(),
    price: row.price,
    roomIds: rooms.map((room) => room.id),
    roomLabels: rooms.map((room) => room.label),
    created: false,
  };
}

async function pruneExpiredHolds(client: PoolClient, categoryId: string): Promise<void> {
  await client.query(
    `UPDATE inventory_holds SET status = 'expired', updated_at = now()
      WHERE category_id = $1 AND status = 'active' AND expires_at <= now()`,
    [categoryId],
  );
}

/** Release a hold. Idempotent for released/expired holds; consumed is 409. */
export async function releaseHold(
  pool: Pool,
  holdId: string,
  rawToken: string,
): Promise<{ ok: true; status: string }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const probe = await client.query<{ category_id: string }>(
      `SELECT category_id FROM inventory_holds WHERE id = $1`,
      [holdId],
    );
    if (!probe.rows[0]) fail(404, "hold_not_found");
    await lockReservationCategory(client, probe.rows[0]?.category_id as string);
    const locked = await client.query<{
      status: string;
      token_hash: string;
      expires_at: Date;
      guest_user_id: string | null;
    }>(
      `SELECT status, token_hash, expires_at, guest_user_id
         FROM inventory_holds WHERE id = $1 FOR UPDATE`,
      [holdId],
    );
    const row = locked.rows[0] as {
      status: string;
      token_hash: string;
      expires_at: Date;
      guest_user_id: string | null;
    };
    if (!rawToken || !safeHashEqual(hashToken(rawToken), row.token_hash)) {
      fail(403, "hold_token_invalid");
    }
    if (row.status === "consumed") fail(409, "hold_already_consumed");
    let status = row.status;
    if (row.status === "active") {
      status = new Date(row.expires_at).getTime() <= Date.now() ? "expired" : "released";
      await client.query(
        `UPDATE inventory_holds SET status = $2, updated_at = now() WHERE id = $1`,
        [holdId, status],
      );
      await audit(client, row.guest_user_id, `hold.${status}`, holdId);
    }
    await client.query("COMMIT");
    return { ok: true, status };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// --- Reservation creation --------------------------------------------------------

export type ReservationSourceChannel =
  | "website"
  | "phone"
  | "walk_in"
  | "email"
  | "messenger"
  | "whatsapp"
  | "instagram"
  | "booking_com"
  | "expedia"
  | "other";

export interface InitialReservationPayment {
  amountMinor: number;
  method: "cash" | "card_terminal" | "bank_transfer" | "other";
  note: string;
}

export interface CreateReservationInput extends StayInput {
  clientRequestId: string;
  guest: GuestInput;
  language?: string;
  source: "website" | "staff";
  sourceChannel?: ReservationSourceChannel;
  externalReference?: string | null;
  commissionMinor?: number;
  commissionPercent?: number | null;
  manualTotalMinor?: number | null;
  calendarColor?: string | null;
  collectionMethod?: "property" | "platform" | "virtual_card" | "bank_transfer";
  initialPayment?: InitialReservationPayment | null;
  status: "pending" | "confirmed";
  roomId: string | null;
  notes: string;
  /** Signed-in guest who made a website booking; null for anonymous/staff. */
  guestUserId: string | null;
  /** Staff actor for staff-created bookings; null for website. */
  actorId: string | null;
  holdId: string | null;
  holdToken: string | null;
}

export interface ReservationResult {
  id: string;
  reference: string;
  email: string;
  status: string;
  price: PriceBreakdown;
  categoryId: string;
  roomId: string | null;
  roomIds: string[];
  roomLabels: string[];
  paymentChoice: PaymentChoice | null;
  sourceChannel: ReservationSourceChannel;
  externalReference: string | null;
  commissionMinor: number;
  paidMinor: number;
  balanceMinor: number;
  /** Temporary-hold deadline for a pending offline reservation, else null. */
  paymentDueAt: string | null;
  created: boolean;
}

const reservationFingerprint = (input: CreateReservationInput): string =>
  requestFingerprint({
    kind: "reservation",
    source: input.source,
    sourceChannel: input.sourceChannel ?? (input.source === "website" ? "website" : "other"),
    externalReference: input.externalReference?.trim() || null,
    commissionMinor: input.commissionMinor ?? 0,
    initialPayment: input.initialPayment ?? null,
    status: input.status,
    categoryId: input.categoryId,
    ratePlanId: input.ratePlanId,
    roomId: input.roomId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    rooms: input.rooms,
    adults: input.adults,
    children: input.children,
    paymentChoice: input.paymentChoice ?? null,
    guest: input.guest,
    notes: input.notes,
    holdId: input.holdId,
  });

interface ExistingReservation {
  id: string;
  reference: string;
  guest_email: string | null;
  status: string;
  price: PriceBreakdown;
  category_id: string;
  room_id: string | null;
  rate_plan_snapshot: { paymentChoice?: PaymentChoice | null } | null;
  source_channel: ReservationSourceChannel;
  external_reference: string | null;
  commission_minor: string | number;
  request_fingerprint: string | null;
  payment_due_at: Date | string | null;
}

async function replayResult(
  db: DbLike,
  row: ExistingReservation,
  fingerprint: string,
): Promise<ReservationResult> {
  if (!row.request_fingerprint || row.request_fingerprint !== fingerprint) {
    fail(409, "idempotency_conflict");
  }
  const rooms = await assignedRoomsForReservation(db, row.id);
  const paid = await db.query<{ net: string }>(
    `SELECT COALESCE(sum(CASE
              WHEN kind = 'payment' AND status = 'succeeded' THEN base_amount_minor
              WHEN kind = 'refund' AND status IN ('refund_pending','refund_completed')
                THEN -base_amount_minor ELSE 0 END), 0)::text AS net
       FROM payments WHERE reservation_id = $1`,
    [row.id],
  );
  const paidMinor = Number(paid.rows[0]?.net ?? 0);
  return {
    id: row.id,
    reference: row.reference,
    email: row.guest_email ?? "",
    status: row.status,
    price: row.price,
    categoryId: row.category_id,
    roomId: row.room_id,
    roomIds: rooms.map((room) => room.id),
    roomLabels: rooms.map((room) => room.label),
    paymentChoice: row.rate_plan_snapshot?.paymentChoice ?? null,
    sourceChannel: row.source_channel,
    externalReference: row.external_reference,
    commissionMinor: Number(row.commission_minor ?? 0),
    paidMinor,
    balanceMinor: row.status === "cancelled" ? 0 : Math.max(0, row.price.totalMinor - paidMinor),
    paymentDueAt: row.payment_due_at ? new Date(row.payment_due_at).toISOString() : null,
    created: false,
  };
}

/** Replay lookup used before captcha/rate limits; null when nothing exists. */
export async function findReservationReplay(
  pool: Pool,
  input: CreateReservationInput,
): Promise<ReservationResult | null> {
  const existing = await pool.query<ExistingReservation>(
    `SELECT id, reference, guest_email, status, price, category_id, room_id,
              rate_plan_snapshot, source_channel, external_reference,
              commission_minor, request_fingerprint, payment_due_at
       FROM reservations WHERE client_request_id = $1`,
    [input.clientRequestId],
  );
  const row = existing.rows[0];
  return row ? replayResult(pool, row, reservationFingerprint(input)) : null;
}

const REFERENCE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newReference(): string {
  let reference = "SP-";
  for (let i = 0; i < 6; i++) {
    reference += REFERENCE_CHARS[randomInt(REFERENCE_CHARS.length)];
  }
  return reference;
}

/**
 * Recheck the staff actor inside the write transaction: dashboard trust
 * (verified email or admin-created team credential, no pending forced
 * password change) and a staff/admin role row, taken FOR SHARE so a
 * concurrent role revocation
 * cannot commit underneath the write. The route guard alone is not enough
 * because the role can be revoked between guard and commit.
 */
async function assertStaffActor(client: PoolClient, actorId: string): Promise<void> {
  const actor = await client.query<{ role: string }>(
    `SELECT role FROM user_roles WHERE user_id = $1 FOR SHARE`,
    [actorId],
  );
  const actorRoles = actor.rows.map((row) => row.role);
  const verified = await client.query<{ trusted: boolean }>(
    `SELECT (u.email_verified OR tc.user_id IS NOT NULL)
              AND COALESCE(tc.must_change_password, false) = false AS trusted
       FROM "user" u LEFT JOIN team_credentials tc ON tc.user_id = u.id
      WHERE u.id = $1 FOR SHARE OF u`,
    [actorId],
  );
  if (!actorRoles.some((role) => role === "staff" || role === "admin")) {
    fail(403, actorRoles.includes("viewer") ? "viewer_read_only" : "staff_required");
  }
  if (!verified.rows[0]?.trusted) {
    fail(403, "staff_required");
  }
}

/**
 * Customer-supplied reservation data is read-only for staff. Only an admin
 * may make an explicit correction, rechecked inside the write transaction
 * so a role revocation cannot slip between the route guard and commit.
 */
async function assertAdminActor(client: PoolClient, actorId: string): Promise<void> {
  const actor = await client.query(
    `SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin' FOR SHARE`,
    [actorId],
  );
  const verified = await client.query<{ trusted: boolean }>(
    `SELECT (u.email_verified OR tc.user_id IS NOT NULL)
              AND COALESCE(tc.must_change_password, false) = false AS trusted
       FROM "user" u LEFT JOIN team_credentials tc ON tc.user_id = u.id
      WHERE u.id = $1 FOR SHARE OF u`,
    [actorId],
  );
  if (!actor.rowCount || !verified.rows[0]?.trusted) {
    fail(403, "customer_data_admin_only");
  }
}

/**
 * Create a reservation in one transaction: idempotency check, category
 * serialization, hold consumption, server pricing, locked availability,
 * insert, audit, and email outbox intents commit or roll back together.
 * Website bookings are always pending with no room assignment; staff
 * bookings may be room-assigned and may start confirmed with a balance
 * only under a pay-at-property policy (Instinct #76). A staff booking
 * left pending is a temporary hold with a settings-driven deadline
 * (Instinct #98). Staff role and verified email are rechecked inside
 * the transaction.
 */
export async function createReservation(
  pool: Pool,
  input: CreateReservationInput,
): Promise<ReservationResult> {
  if (
    input.source === "website" &&
    (input.status !== "pending" || input.roomId || !input.guestUserId)
  ) {
    fail(400, "invalid_request");
  }
  if (input.roomId && input.rooms !== 1) fail(400, "invalid_rooms");
  const sourceChannel = input.sourceChannel ?? (input.source === "website" ? "website" : "other");
  const externalReference = input.externalReference?.trim() || null;
  const commissionMinor = input.commissionMinor ?? 0;
  if (input.source === "website" && sourceChannel !== "website") fail(400, "invalid_request");
  if (input.source === "staff" && sourceChannel === "website") fail(400, "invalid_request");
  if (["booking_com", "expedia"].includes(sourceChannel) && !externalReference) {
    fail(400, "external_reference_required");
  }
  if (!Number.isSafeInteger(commissionMinor) || commissionMinor < 0) {
    fail(400, "invalid_commission");
  }
  if (
    input.initialPayment &&
    (!Number.isSafeInteger(input.initialPayment.amountMinor) ||
      input.initialPayment.amountMinor <= 0)
  ) {
    fail(400, "invalid_initial_payment");
  }
  const fingerprint = reservationFingerprint(input);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `reservation-request:${input.clientRequestId}`,
    ]);
    const existing = await client.query<ExistingReservation>(
      `SELECT id, reference, guest_email, status, price, category_id, room_id,
              rate_plan_snapshot, source_channel, external_reference,
              commission_minor, request_fingerprint, payment_due_at
         FROM reservations WHERE client_request_id = $1 FOR UPDATE`,
      [input.clientRequestId],
    );
    if (existing.rows[0]) {
      const replay = await replayResult(client, existing.rows[0], fingerprint);
      await client.query("COMMIT");
      return replay;
    }
    if (input.source === "staff") {
      if (!input.actorId) fail(403, "staff_required");
      await assertStaffActor(client, input.actorId as string);
    }
    if (externalReference) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `reservation-external:${sourceChannel}:${externalReference.toLowerCase()}`,
      ]);
      const duplicate = await client.query(
        `SELECT id FROM reservations
          WHERE source_channel = $1
            AND lower(trim(external_reference)) = lower(trim($2))
            AND status IN ('pending', 'awaiting_payment', 'confirmed')
          LIMIT 1`,
        [sourceChannel, externalReference],
      );
      if (duplicate.rows[0]) fail(409, "external_reference_duplicate");
    }
    await lockReservationCategory(client, input.categoryId);
    await pruneExpiredHolds(client, input.categoryId);

    let price: PriceBreakdown;
    let snapshot: {
      name: unknown;
      cancellation: string;
      payment: string;
      paymentChoice?: PaymentChoice | null;
      depositPercent?: number;
      pricingMode?: "room" | "per_person";
      perPersonRateMinor?: number;
      occupancyRates?: Partial<Record<"1" | "2" | "3", number>>;
      guestsPerRoom?: number[];
      discountPercent?: number;
      discountStartDate?: string;
      discountEndDate?: string;
      categoryId?: string;
      roomIds?: string[];
      roomLabels?: string[];
    };
    let roomName: unknown;
    let exactRooms: ExactRoom[] = [];
    let holdHours = DEFAULT_OFFLINE_PENDING_HOLD_HOURS;
    if (input.holdId) {
      const hold = await lockAndValidateHold(client, input);
      // The exact-room DB guard must not treat this customer's own validated
      // hold as a competing booking while it is converted in this same
      // transaction. The setting is transaction-local and set only here,
      // after token/owner/category/date validation.
      await client.query(`SELECT set_config('siwa.converting_hold_id', $1, true)`, [input.holdId]);
      price = hold.price;
      snapshot = hold.rate_plan_snapshot;
      // The category must still be sellable; the held price/terms are honored
      // even if the rate plan was edited or deactivated during the hold.
      // A website booking is still refused when the category or plan was
      // marked test after the hold was created (0032); staff conversions
      // of their own test holds stay allowed.
      const category = await client.query<CategoryRow>(
        `SELECT id, name, max_occupancy, min_occupancy, deposit_percent::text,
              discount_percent::text, discount_start_date, discount_end_date, active, is_test
         FROM room_categories
          WHERE id = $1 AND active = true FOR SHARE`,
        [input.categoryId],
      );
      if (!category.rows[0]) fail(409, "category_unavailable");
      if (
        input.source === "website" &&
        (category.rows[0]?.is_test || isTestMarkedName(category.rows[0]?.name))
      ) {
        fail(409, "category_unavailable");
      }
      if (input.source === "website") {
        const plan = await client.query<{ is_test: boolean }>(
          `SELECT is_test FROM rate_plans WHERE id = $1 AND category_id = $2 FOR SHARE`,
          [input.ratePlanId, input.categoryId],
        );
        if (!plan.rows[0] || plan.rows[0].is_test) fail(409, "rate_unavailable");
      }
      roomName = category.rows[0]?.name;
      if (
        !category.rows[0] ||
        !guestsPerRoomDistribution(
          input.adults + input.children,
          input.rooms,
          minOccupancyFor(category.rows[0]),
          category.rows[0].max_occupancy,
        )
      ) {
        fail(409, "occupancy");
      }
    } else {
      // Website bookings refuse test rows; staff offline bookings may use
      // them for dashboard testing (see quoteStay).
      const quoted = await quoteStay(client, input, {
        lock: true,
        includeTestData: input.source === "staff",
        publicOnly: input.source === "website",
      });
      price = quoted.price;
      snapshot = {
        name: quoted.plan.name,
        cancellation: quoted.plan.cancellation,
        payment: snapshotPayment(quoted.plan, input.paymentChoice),
        paymentChoice: input.paymentChoice ?? null,
        depositPercent: effectiveDepositPercent(quoted.category, quoted.plan),
        pricingMode: quoted.price.pricingMode ?? "room",
        perPersonRateMinor: quoted.price.perPersonRateMinor ?? 0,
        occupancyRates: quoted.price.occupancyRates ?? {},
        guestsPerRoom: quoted.price.guestsPerRoom ?? [],
        ...snapshotDiscount(quoted.price),
        categoryId: input.categoryId,
      };
      roomName = quoted.category.name;
      holdHours = offlinePendingHoldHours(quoted.settings.offline_pending_hold_hours);
    }

    if (input.source === "staff" && input.manualTotalMinor && input.manualTotalMinor > 0) {
      const ratio = price.totalMinor > 0 ? price.depositMinor / price.totalMinor : 0;
      const depositMinor = Math.min(
        input.manualTotalMinor,
        Math.round(input.manualTotalMinor * ratio),
      );
      price = {
        ...price,
        totalMinor: input.manualTotalMinor,
        depositMinor,
        balanceMinor: input.manualTotalMinor - depositMinor,
      };
    }
    if (commissionMinor > price.totalMinor) fail(400, "invalid_commission");
    if (input.initialPayment && input.initialPayment.amountMinor > price.totalMinor) {
      fail(400, "payment_amount_exceeds_total");
    }
    if (input.source === "staff" && input.paymentChoice === "deposit") {
      const configuredDeposit = price.depositMinor;
      const depositMinor =
        configuredDeposit > 0 && configuredDeposit < price.totalMinor
          ? configuredDeposit
          : input.initialPayment
            ? Math.min(input.initialPayment.amountMinor, price.totalMinor)
            : 0;
      if (depositMinor <= 0 || depositMinor >= price.totalMinor) {
        fail(400, "deposit_not_configured");
      }
      price = {
        ...price,
        depositMinor,
        balanceMinor: price.totalMinor - depositMinor,
      };
      snapshot = {
        ...snapshot,
        payment: "deposit",
        paymentChoice: "deposit",
        depositPercent: Math.round((depositMinor / price.totalMinor) * 10000) / 100,
      };
    }
    if (input.source === "staff" && input.paymentChoice === "full") {
      price = { ...price, depositMinor: price.totalMinor, balanceMinor: 0 };
      snapshot = { ...snapshot, payment: "full_prepay", paymentChoice: "full" };
    }
    // Confirmation requires the frozen policy target: the deposit for a
    // deposit booking (remainder due at the property), the full total
    // for full prepay, and nothing up front for offline pay-at-property.
    const confirmedWithBalance =
      input.status === "confirmed" && (input.initialPayment?.amountMinor ?? 0) < price.totalMinor;
    if (
      input.source === "staff" &&
      input.status === "confirmed" &&
      (input.initialPayment?.amountMinor ?? 0) <
        (snapshot.payment === "deposit"
          ? price.depositMinor
          : snapshot.payment === "pay_at_property"
            ? 0
            : price.totalMinor)
    ) {
      fail(409, "payment_required_before_confirmation");
    }
    // A pending offline booking holds its room only until this deadline
    // (Instinct #98); the maintenance expiry then cancels it and frees
    // availability. Confirmed and website bookings carry no such deadline.
    const paymentDueAt =
      input.source === "staff" && input.status === "pending"
        ? new Date(Date.now() + holdHours * 3_600_000)
        : null;

    const available = await availableRoomsForStay(
      client,
      input.categoryId,
      input.checkIn,
      input.checkOut,
      input.holdId ? { excludeHoldId: input.holdId } : {},
    );
    if (available < input.rooms) fail(409, "sold_out");
    if (input.holdId) {
      exactRooms = await assignedRoomsForHold(client, input.holdId);
      // Legacy holds created before exact assignments select now, still
      // under the category lock and excluding their own category count.
      if (exactRooms.length !== input.rooms) {
        exactRooms = await selectExactRooms(client, input, {
          excludeHoldId: input.holdId,
          preferredRoomId: input.roomId,
        });
      }
    } else {
      exactRooms = await selectExactRooms(client, input, {
        preferredRoomId: input.roomId,
      });
    }
    snapshot = {
      ...snapshot,
      categoryId: input.categoryId,
      roomIds: exactRooms.map((room) => room.id),
      roomLabels: exactRooms.map((room) => room.label),
    };
    const primaryRoomId = exactRooms[0]?.id ?? null;

    const nights = nightsBetween(input.checkIn, input.checkOut);
    let inserted: { id: string; reference: string } | null = null;
    for (let attempt = 0; attempt < 10 && !inserted; attempt++) {
      const reference = newReference();
      await client.query("SAVEPOINT reservation_insert");
      try {
        const result = await client.query<{ id: string; reference: string }>(
          `INSERT INTO reservations
             (reference, category_id, room_id, rate_plan_id, check_in, check_out,
              nights, rooms, adults, children, guest_name, guest_email, guest_phone,
              guest_country, guest_arrival_time, guest_requests, guest_user_id,
              status, price, rate_plan_snapshot, notes, assigned_to, source,
              source_channel, external_reference, commission_minor,
              commission_percent, collection_method, payout_due_date, guest_nationality, calendar_color,
              client_request_id, request_fingerprint, payment_due_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                   $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26,
                   $27, $28, $29, $30, $31, $32, $33, $34)
           RETURNING id, reference`,
          [
            reference,
            input.categoryId,
            primaryRoomId,
            input.ratePlanId,
            input.checkIn,
            input.checkOut,
            nights,
            input.rooms,
            input.adults,
            input.children,
            input.guest.name,
            input.guest.email || null,
            input.guest.phone,
            input.guest.country,
            input.guest.arrivalTime,
            input.guest.requests,
            input.guestUserId,
            input.status,
            JSON.stringify(price),
            JSON.stringify(snapshot),
            input.notes,
            input.source === "staff" ? input.actorId : null,
            input.source,
            sourceChannel,
            externalReference,
            commissionMinor,
            input.commissionPercent ?? null,
            input.collectionMethod ?? "property",
            null,
            input.guest.nationality ?? "",
            input.calendarColor ?? null,
            input.clientRequestId,
            fingerprint,
            paymentDueAt,
          ],
        );
        await client.query("RELEASE SAVEPOINT reservation_insert");
        inserted = result.rows[0] as { id: string; reference: string };
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT reservation_insert");
        await client.query("RELEASE SAVEPOINT reservation_insert");
        const pgError = error as { code?: string; constraint?: string };
        if (pgError.code === "23P01") fail(409, "room_unavailable");
        if (
          pgError.code === "23505" &&
          pgError.constraint === "reservations_active_external_reference_uidx"
        ) {
          fail(409, "external_reference_duplicate");
        }
        if (pgError.code !== "23505") throw error;
        // Unique violation: either the reference collided (retry) or a
        // concurrent duplicate won the client_request_id (replay/conflict).
        const winner = await client.query<ExistingReservation>(
          `SELECT id, reference, guest_email, status, price, category_id, room_id,
                    rate_plan_snapshot, source_channel, external_reference,
                    commission_minor, request_fingerprint, payment_due_at
             FROM reservations WHERE client_request_id = $1`,
          [input.clientRequestId],
        );
        if (winner.rows[0]) {
          const replay = await replayResult(client, winner.rows[0], fingerprint);
          await client.query("COMMIT");
          return replay;
        }
      }
    }
    if (!inserted) throw new BookingError(500, "reference_generation_failed");
    const reservation = inserted;
    for (const room of [...exactRooms].sort((a, b) => a.id.localeCompare(b.id))) {
      await client.query(
        `INSERT INTO reservation_room_assignments (reservation_id, room_id) VALUES ($1, $2)`,
        [reservation.id, room.id],
      );
    }

    let paidMinor = 0;
    if (input.initialPayment) {
      const payment = await client.query<{ id: string }>(
        `INSERT INTO payments
           (reservation_id, kind, amount_minor, currency, status, method,
            base_amount_minor, exchange_rate, note, external_reference, recorded_by)
         VALUES ($1, 'payment', $2, 'USD', 'succeeded', $3, $2, 1, $4, $5, $6)
         RETURNING id`,
        [
          reservation.id,
          input.initialPayment.amountMinor,
          input.initialPayment.method,
          input.initialPayment.note ||
            `Offline ${sourceChannel} payment for ${reservation.reference}`,
          `OFFLINE:${input.clientRequestId}`,
          input.actorId,
        ],
      );
      paidMinor = input.initialPayment.amountMinor;
      await audit(
        client,
        input.actorId,
        "payment.offline_recorded",
        payment.rows[0]?.id ?? reservation.id,
        {
          reservationId: reservation.id,
          sourceChannel,
          externalReference,
          amountMinor: paidMinor,
          method: input.initialPayment.method,
          balanceMinor: price.totalMinor - paidMinor,
        },
      );
    }

    if (input.holdId) {
      await client.query(
        `UPDATE inventory_holds
            SET status = 'consumed', reservation_id = $2, updated_at = now()
          WHERE id = $1`,
        [input.holdId, reservation.id],
      );
    }
    await client.query(`UPDATE reservations SET guest_language = $2 WHERE id = $1`, [
      reservation.id,
      input.language ?? "en",
    ]);
    await audit(client, input.actorId ?? input.guestUserId, "reservation.created", reservation.id, {
      reference: reservation.reference,
      source: input.source,
      sourceChannel,
      externalReference,
      commissionMinor,
      initialPaidMinor: paidMinor,
      balanceMinor: price.totalMinor - paidMinor,
      status: input.status,
      holdId: input.holdId,
      categoryId: input.categoryId,
      roomIds: exactRooms.map((room) => room.id),
      paymentChoice: input.paymentChoice ?? null,
      paymentPolicy: snapshot.payment,
      confirmedWithOutstandingBalance: confirmedWithBalance,
      outstandingMinor: Math.max(0, price.totalMinor - paidMinor),
      offlineHoldExpiresAt: paymentDueAt ? paymentDueAt.toISOString() : null,
      ...(paymentDueAt ? { offlinePendingHoldHours: holdHours } : {}),
    });
    await enqueueReservationEmails(
      client,
      input.status === "confirmed" ? "confirmed" : "request_received",
      {
        id: reservation.id,
        reference: reservation.reference,
        guestName: input.guest.name,
        guestEmail: input.guest.email,
        roomName,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        nights,
        adults: input.adults,
        children: input.children,
        rooms: input.rooms,
        status: input.status,
        totalMinor: price.totalMinor,
        currency: price.currency,
        source: sourceChannel,
        language: input.language ?? "en",
        price,
        ratePlanSnapshot: snapshot,
      },
      { staffAlert: true },
    );
    await client.query("COMMIT");
    return {
      id: reservation.id,
      reference: reservation.reference,
      email: input.guest.email,
      status: input.status,
      price,
      categoryId: input.categoryId,
      roomId: primaryRoomId,
      roomIds: exactRooms.map((room) => room.id),
      roomLabels: exactRooms.map((room) => room.label),
      paymentChoice: input.paymentChoice ?? null,
      sourceChannel,
      externalReference,
      commissionMinor,
      paidMinor,
      balanceMinor: Math.max(0, price.totalMinor - paidMinor),
      paymentDueAt: paymentDueAt ? paymentDueAt.toISOString() : null,
      created: true,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    rethrowInventoryConflict(error);
  } finally {
    client.release();
  }
}

async function lockAndValidateHold(
  client: PoolClient,
  input: CreateReservationInput,
): Promise<{
  price: PriceBreakdown;
  rate_plan_snapshot: {
    name: unknown;
    cancellation: string;
    payment: string;
    paymentChoice?: PaymentChoice | null;
    depositPercent?: number;
    categoryId?: string;
    roomIds?: string[];
    roomLabels?: string[];
  };
}> {
  const result = await client.query<{
    category_id: string;
    rate_plan_id: string;
    check_in: string;
    check_out: string;
    rooms: number;
    adults: number;
    children: number;
    guest_email: string | null;
    status: string;
    token_hash: string;
    expires_at: Date;
    price: PriceBreakdown;
    guest_user_id: string | null;
    rate_plan_snapshot: {
      name: unknown;
      cancellation: string;
      payment: string;
      paymentChoice?: PaymentChoice | null;
      depositPercent?: number;
      categoryId?: string;
      roomIds?: string[];
      roomLabels?: string[];
    };
  }>(
    `SELECT category_id, rate_plan_id, check_in::text, check_out::text, rooms,
            adults, children, guest_email, guest_user_id, status, token_hash, expires_at,
            price, rate_plan_snapshot
       FROM inventory_holds WHERE id = $1 FOR UPDATE`,
    [input.holdId],
  );
  const hold = result.rows[0];
  if (!hold) throw new BookingError(404, "hold_not_found");
  if (!input.holdToken || !safeHashEqual(hashToken(input.holdToken), hold.token_hash)) {
    fail(403, "hold_token_invalid");
  }
  if (hold.status !== "active" || new Date(hold.expires_at).getTime() <= Date.now()) {
    fail(409, "hold_no_longer_active");
  }
  if (
    hold.category_id !== input.categoryId ||
    hold.rate_plan_id !== input.ratePlanId ||
    hold.check_in !== input.checkIn ||
    hold.check_out !== input.checkOut ||
    hold.rooms !== input.rooms ||
    hold.adults !== input.adults ||
    hold.children !== input.children ||
    hold.guest_email !== input.guest.email ||
    hold.guest_user_id !== input.guestUserId ||
    (hold.rate_plan_snapshot.paymentChoice ?? null) !== (input.paymentChoice ?? null)
  ) {
    fail(409, "hold_mismatch");
  }
  return hold;
}

// --- Guest lookup and cancellation ----------------------------------------------

export interface GuestReservationView {
  reservation: Record<string, unknown>;
  payments: Record<string, unknown>[];
  category: { id: string; name: unknown; photos: string[] } | null;
  /** Legacy alias of changeRequestable (the button asks management). */
  cancellable: boolean;
  /** Email/signed-link proof may ask management to cancel or move dates. */
  changeRequestable: boolean;
}

const GUEST_RESERVATION_COLUMNS = `
  id, reference, category_id, rate_plan_id, check_in::text AS check_in,
  check_out::text AS check_out, nights, rooms, adults, children, guest_name,
  guest_email, guest_phone, guest_country, guest_arrival_time, guest_requests,
  status, price, rate_plan_snapshot, source, created_at, updated_at`;

/**
 * A guest may ask management to cancel or move a live booking. Asking is
 * not deciding: no fee or policy is invented here, whatever the frozen
 * cancellation kind says, and the reservation only changes when staff or
 * an admin act on the request through the existing dashboard paths.
 */
function isChangeRequestable(row: { status: string; check_out: string }): boolean {
  return (
    (BLOCKING_STATUSES as readonly string[]).includes(row.status) && row.check_out > todayUtc()
  );
}

/**
 * How a guest proved the booking is theirs. Email and the signed email
 * link are full manage proofs; phone last-4 is a view-only alternative
 * for guests who lost the email, so it never unlocks cancellation and
 * its view masks contact details instead of handing them back.
 */
export type GuestProof =
  | { kind: "email"; email: string }
  | { kind: "phone"; phoneLast4: string }
  | { kind: "signed_link" };

const maskEmail = (value: unknown): string => {
  const email = typeof value === "string" ? value : "";
  const at = email.indexOf("@");
  if (at < 1) return "";
  return `${email[0]}•••@${email.slice(at + 1)}`;
};

const maskPhone = (value: unknown): string => {
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  return digits.length >= 4 ? `•••${digits.slice(-4)}` : "";
};

/** Contact details are only echoed back to a proof that already knows them. */
function presentGuestRow(row: Record<string, unknown>, proof: GuestProof): Record<string, unknown> {
  if (proof.kind !== "phone") return row;
  return {
    ...row,
    guest_email: maskEmail(row.guest_email),
    guest_phone: maskPhone(row.guest_phone),
    guest_requests: "",
  };
}

async function guestView(
  db: DbLike,
  reservation: Record<string, unknown>,
  proof: GuestProof = { kind: "email", email: "" },
): Promise<GuestReservationView> {
  const payments = await db.query(
    `SELECT id, kind, amount_minor::text AS amount_minor, currency, status,
            method, base_amount_minor::text AS base_amount_minor,
            exchange_rate::text AS exchange_rate, created_at
       FROM payments WHERE reservation_id = $1 ORDER BY created_at, id`,
    [reservation.id],
  );
  const tabLink = await db.query<{ url: string }>(
    `SELECT url FROM reservation_payment_links WHERE reservation_id = $1`,
    [reservation.id],
  );
  const category = await db.query<{ id: string; name: unknown; photos: string[] }>(
    `SELECT id, name, photos FROM room_categories WHERE id = $1`,
    [reservation.category_id],
  );
  return {
    reservation: {
      ...presentGuestRow(reservation, proof),
      tab_payment_link_url: tabLink.rows[0]?.url ?? null,
    },
    payments: payments.rows as Record<string, unknown>[],
    category: category.rows[0] ?? null,
    // Phone last-4 is view-only: change requests still need the email
    // or the signed link from the confirmation email.
    cancellable:
      proof.kind !== "phone" &&
      isChangeRequestable(reservation as { status: string; check_out: string }),
    changeRequestable:
      proof.kind !== "phone" &&
      isChangeRequestable(reservation as { status: string; check_out: string }),
  };
}

function proofMatches(row: Record<string, unknown>, proof: GuestProof): boolean {
  if (proof.kind === "signed_link") return true;
  if (proof.kind === "email") {
    return (
      typeof row.guest_email === "string" &&
      row.guest_email.toLowerCase() === proof.email.toLowerCase()
    );
  }
  return phoneLast4Matches(String(row.guest_phone ?? ""), proof.phoneLast4);
}

/**
 * Reference + proof lookup; guest-safe fields only, generic 404 otherwise.
 * The signed-link proof is verified by the route before this call, so here
 * it only needs the reference to resolve.
 */
export async function lookupGuestReservation(
  pool: Pool,
  reference: string,
  proof: GuestProof,
): Promise<GuestReservationView> {
  const result = await pool.query(
    `SELECT ${GUEST_RESERVATION_COLUMNS} FROM reservations WHERE reference = $1`,
    [reference],
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row || !proofMatches(row, proof)) throw new BookingError(404, "reservation_not_found");
  return guestView(pool, row, proof);
}

export interface GuestChangeRequestResult {
  requestId: string;
  kind: "cancellation" | "date_change";
  status: "pending";
  /** True when an identical pending request already existed. */
  replay: boolean;
  reference: string;
  reservationStatus: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  available: boolean | null;
  oldTotalMinor: number | null;
  newTotalMinor: number | null;
  priceDifferenceMinor: number | null;
}

export interface GuestDateChangePreview {
  reference: string;
  oldCheckIn: string;
  oldCheckOut: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  available: boolean;
  availableRooms: number;
  oldTotalMinor: number;
  newTotalMinor: number;
  priceDifferenceMinor: number;
  currency: "USD";
}

/**
 * Quote failures that still leave a valid request for management to
 * review. The manage page tells the guest they can send the request when
 * the requested dates are unavailable, so the request endpoint must not
 * turn that promise into a dead end when pricing cannot be produced.
 * Invalid or unchanged dates are deliberately absent: those are guest
 * input errors, not management decisions.
 */
const DATE_CHANGE_QUOTE_REVIEW_CODES = new Set([
  "category_unavailable",
  "rate_unavailable",
  "occupancy",
  "sold_out",
  "room_unavailable",
  "stay_length",
]);

interface GuestDateChangeRequestQuote {
  checkIn: string;
  checkOut: string;
  nights: number;
  available: boolean;
  oldTotalMinor: number;
  newTotalMinor: number | null;
  priceDifferenceMinor: number | null;
  quoteError: string | null;
}

type GuestChangeRow = Record<string, unknown> & {
  id: string;
  reference: string;
  category_id: string;
  rate_plan_id: string;
  room_id?: string | null;
  check_in: string;
  check_out: string;
  rooms: number;
  adults: number;
  children: number;
  guest_name: string;
  guest_email: string | null;
  guest_phone: string;
  status: string;
  price: PriceBreakdown;
  rate_plan_snapshot: { paymentChoice?: PaymentChoice | null } | null;
};

const GUEST_CHANGE_COLUMNS = `${GUEST_RESERVATION_COLUMNS}, room_id`;

async function lockGuestReservation(
  client: PoolClient,
  reference: string,
  proof: Exclude<GuestProof, { kind: "phone" }>,
): Promise<GuestChangeRow> {
  const probe = await client.query(
    `SELECT ${GUEST_CHANGE_COLUMNS} FROM reservations WHERE reference = $1`,
    [reference],
  );
  const probed = probe.rows[0] as GuestChangeRow | undefined;
  if (!probed || !proofMatches(probed, proof)) {
    throw new BookingError(404, "reservation_not_found");
  }
  await lockReservationCategory(client, probed.category_id);
  const locked = await client.query(
    `SELECT ${GUEST_CHANGE_COLUMNS} FROM reservations WHERE reference = $1 FOR UPDATE`,
    [reference],
  );
  const row = locked.rows[0] as GuestChangeRow | undefined;
  if (!row || !proofMatches(row, proof)) fail(404, "reservation_not_found");
  return row as GuestChangeRow;
}

function assertChangeRequestable(row: GuestChangeRow): void {
  if (row.status === "cancelled") fail(409, "already_cancelled");
  if (!isChangeRequestable(row)) fail(409, "not_changeable");
}

async function dateChangeQuote(
  db: DbLike,
  row: GuestChangeRow,
  checkIn: string,
  checkOut: string,
): Promise<GuestDateChangePreview> {
  if (checkIn === row.check_in && checkOut === row.check_out) {
    fail(409, "dates_unchanged");
  }
  // Server pricing only, on the booking's own plan even if it was later
  // deactivated or marked as test inventory, excluding this reservation
  // from the availability count so overlapping its own nights never reads
  // as sold out. This is an existing booking asking management to review
  // new dates, not a public sale of that category or plan.
  const quoted = await quoteStay(
    db,
    {
      categoryId: row.category_id,
      ratePlanId: row.rate_plan_id,
      checkIn,
      checkOut,
      rooms: row.rooms,
      adults: row.adults,
      children: row.children,
      paymentChoice: row.rate_plan_snapshot?.paymentChoice ?? undefined,
    },
    { includeInactiveRate: true, includeInactiveCategory: true, includeTestData: true },
  );
  const availableRooms = await availableRoomsForStay(db, row.category_id, checkIn, checkOut, {
    excludeReservationId: row.id,
  });
  const assigned = await assignedRoomsForReservation(db, row.id);
  const roomIds = assigned.length
    ? assigned.map((room) => room.id)
    : row.room_id
      ? [row.room_id]
      : [];
  let roomsFree = true;
  for (const roomId of roomIds) {
    try {
      await assertRoomAvailable(db, row.category_id, roomId, checkIn, checkOut, row.id);
    } catch (error) {
      if (error instanceof BookingError && error.code === "room_unavailable") roomsFree = false;
      else throw error;
    }
  }
  const oldTotalMinor = Number(row.price?.totalMinor ?? 0);
  return {
    reference: row.reference,
    oldCheckIn: row.check_in,
    oldCheckOut: row.check_out,
    checkIn,
    checkOut,
    nights: nightsBetween(checkIn, checkOut),
    available: availableRooms >= row.rooms && roomsFree,
    availableRooms,
    oldTotalMinor,
    newTotalMinor: quoted.price.totalMinor,
    priceDifferenceMinor: quoted.price.totalMinor - oldTotalMinor,
    currency: "USD",
  };
}

/** Read-only availability + price-difference check before a guest asks. */
export async function previewGuestDateChange(
  pool: Pool,
  reference: string,
  proof: Exclude<GuestProof, { kind: "phone" }>,
  checkIn: string,
  checkOut: string,
): Promise<GuestDateChangePreview> {
  const found = await pool.query(
    `SELECT ${GUEST_CHANGE_COLUMNS} FROM reservations WHERE reference = $1`,
    [reference],
  );
  const row = found.rows[0] as GuestChangeRow | undefined;
  if (!row || !proofMatches(row, proof)) throw new BookingError(404, "reservation_not_found");
  assertChangeRequestable(row);
  return dateChangeQuote(pool, row, checkIn, checkOut);
}

const moneyText = (minor: number): string =>
  `${minor < 0 ? "-" : ""}USD ${(Math.abs(minor) / 100).toFixed(2)}`;

/**
 * Record a guest cancellation or date-change request for management.
 * The reservation itself is untouched: the structured request, a staff
 * inbox message (contact_messages, so it lands in Messages with the
 * usual unread counts and realtime), and the audit row commit together.
 * A second pending request of the same kind returns the first one; a
 * date-change repeat with different dates is a conflict, never a silent
 * overwrite of what management is already reviewing.
 */
export async function requestGuestReservationChange(
  pool: Pool,
  input: {
    reference: string;
    proof: Exclude<GuestProof, { kind: "phone" }>;
    kind: "cancellation" | "date_change";
    clientRequestId: string;
    checkIn?: string;
    checkOut?: string;
  },
): Promise<GuestChangeRequestResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = await lockGuestReservation(client, input.reference, input.proof);
    assertChangeRequestable(row);

    const existing = await client.query(
      `SELECT id, kind, requested_check_in::text AS requested_check_in,
              requested_check_out::text AS requested_check_out, available,
              old_total_minor::text AS old_total_minor,
              new_total_minor::text AS new_total_minor,
              price_difference_minor::text AS price_difference_minor
         FROM reservation_change_requests
        WHERE reservation_id = $1 AND kind = $2 AND status = 'pending'
        FOR UPDATE`,
      [row.id, input.kind],
    );
    const prior = existing.rows[0] as Record<string, unknown> | undefined;
    if (prior) {
      if (
        input.kind === "date_change" &&
        (prior.requested_check_in !== input.checkIn || prior.requested_check_out !== input.checkOut)
      ) {
        fail(409, "change_request_pending");
      }
      await client.query("COMMIT");
      const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      return {
        requestId: String(prior.id),
        kind: input.kind,
        status: "pending",
        replay: true,
        reference: row.reference,
        reservationStatus: row.status,
        requestedCheckIn: (prior.requested_check_in as string | null) ?? null,
        requestedCheckOut: (prior.requested_check_out as string | null) ?? null,
        available: typeof prior.available === "boolean" ? prior.available : null,
        oldTotalMinor: num(prior.old_total_minor),
        newTotalMinor: num(prior.new_total_minor),
        priceDifferenceMinor: num(prior.price_difference_minor),
      };
    }

    let preview: GuestDateChangeRequestQuote | null = null;
    if (input.kind === "date_change") {
      if (!input.checkIn || !input.checkOut) fail(400, "invalid_dates");
      try {
        const quoted = await dateChangeQuote(
          client,
          row,
          input.checkIn as string,
          input.checkOut as string,
        );
        preview = { ...quoted, quoteError: null };
      } catch (error) {
        if (!(error instanceof BookingError) || !DATE_CHANGE_QUOTE_REVIEW_CODES.has(error.code)) {
          throw error;
        }
        preview = {
          checkIn: input.checkIn as string,
          checkOut: input.checkOut as string,
          nights: nightsBetween(input.checkIn as string, input.checkOut as string),
          available: false,
          oldTotalMinor: Number(row.price?.totalMinor ?? 0),
          newTotalMinor: null,
          priceDifferenceMinor: null,
          quoteError: error.code,
        };
      }
    }

    const subject =
      input.kind === "cancellation"
        ? `Cancellation request ${row.reference}`
        : `Date change request ${row.reference}`;
    const message =
      input.kind === "cancellation"
        ? [
            `Guest asked management to cancel booking ${row.reference}.`,
            `Current stay: ${row.check_in} to ${row.check_out}, status ${row.status}.`,
            "The booking has not been cancelled yet. Review it in Reservations before acting.",
          ].join("\n")
        : [
            `Guest asked management to move booking ${row.reference}.`,
            `Current stay: ${row.check_in} to ${row.check_out}, status ${row.status}.`,
            `Requested stay: ${preview?.checkIn} to ${preview?.checkOut} (${preview?.nights} nights).`,
            `Availability at request time: ${preview?.available ? "available" : "not available for the requested rooms"}.`,
            preview?.newTotalMinor === null || preview?.priceDifferenceMinor === null
              ? `Price at request time: current total ${moneyText(preview.oldTotalMinor)}; new total could not be quoted (${preview.quoteError ?? "quote unavailable"}) and needs management review.`
              : `Price at request time: ${moneyText(preview?.oldTotalMinor ?? 0)} to ${moneyText(preview?.newTotalMinor ?? 0)} (difference ${moneyText(preview?.priceDifferenceMinor ?? 0)}).`,
            "The booking dates have not changed yet. Review it in Reservations before acting.",
          ].join("\n");
    const inbox = await client.query<{ id: string }>(
      `INSERT INTO contact_messages (name, email, phone, subject, message, client_request_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        row.guest_name || row.reference,
        row.guest_email ?? "",
        row.guest_phone ?? "",
        subject,
        message,
        input.clientRequestId,
      ],
    );
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO reservation_change_requests
         (reservation_id, kind, proof_kind, client_request_id,
          requested_check_in, requested_check_out, available,
          old_total_minor, new_total_minor, price_difference_minor,
          contact_message_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        row.id,
        input.kind,
        input.proof.kind,
        input.clientRequestId,
        preview?.checkIn ?? null,
        preview?.checkOut ?? null,
        preview?.available ?? null,
        preview?.oldTotalMinor ?? null,
        preview?.newTotalMinor ?? null,
        preview?.priceDifferenceMinor ?? null,
        inbox.rows[0]?.id ?? null,
      ],
    );
    await audit(client, null, `reservation.${input.kind}_requested`, row.id, {
      reference: row.reference,
      proof: input.proof.kind,
      ...(preview
        ? {
            old: {
              checkIn: row.check_in,
              checkOut: row.check_out,
              totalMinor: preview.oldTotalMinor,
            },
            new: {
              checkIn: preview.checkIn,
              checkOut: preview.checkOut,
              totalMinor: preview.newTotalMinor,
            },
            available: preview.available,
            ...(preview.quoteError ? { quoteError: preview.quoteError } : {}),
          }
        : {}),
    });
    await client.query("COMMIT");
    return {
      requestId: inserted.rows[0]?.id as string,
      kind: input.kind,
      status: "pending",
      replay: false,
      reference: row.reference,
      reservationStatus: row.status,
      requestedCheckIn: preview?.checkIn ?? null,
      requestedCheckOut: preview?.checkOut ?? null,
      available: preview?.available ?? null,
      oldTotalMinor: preview?.oldTotalMinor ?? null,
      newTotalMinor: preview?.newTotalMinor ?? null,
      priceDifferenceMinor: preview?.priceDifferenceMinor ?? null,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    // Same clientRequestId raced itself: the first request is the answer.
    if ((error as { code?: string }).code === "23505") {
      const raced = await pool.query(
        `SELECT r.id, r.kind, r.requested_check_in::text AS requested_check_in,
                r.requested_check_out::text AS requested_check_out, r.available,
                r.old_total_minor::text AS old_total_minor,
                r.new_total_minor::text AS new_total_minor,
                r.price_difference_minor::text AS price_difference_minor,
                res.reference, res.status AS reservation_status
           FROM reservation_change_requests r
           JOIN reservations res ON res.id = r.reservation_id
          WHERE r.client_request_id = $1`,
        [input.clientRequestId],
      );
      const prior = raced.rows[0] as Record<string, unknown> | undefined;
      if (prior && prior.reference === input.reference && prior.kind === input.kind) {
        const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
        return {
          requestId: String(prior.id),
          kind: input.kind,
          status: "pending",
          replay: true,
          reference: String(prior.reference),
          reservationStatus: String(prior.reservation_status),
          requestedCheckIn: (prior.requested_check_in as string | null) ?? null,
          requestedCheckOut: (prior.requested_check_out as string | null) ?? null,
          available: typeof prior.available === "boolean" ? prior.available : null,
          oldTotalMinor: num(prior.old_total_minor),
          newTotalMinor: num(prior.new_total_minor),
          priceDifferenceMinor: num(prior.price_difference_minor),
        };
      }
      fail(409, "change_request_pending");
    }
    throw error;
  } finally {
    client.release();
  }
}

// --- Admin-only customer-data corrections ------------------------------------

const RESCHEDULABLE_STATUSES = ["pending", "awaiting_payment", "confirmed"] as const;
const TERMINAL_STATUSES = ["cancelled", "expired", "refunded"] as const;

interface StaffReservationRow {
  id: string;
  reference: string;
  category_id: string;
  room_id: string | null;
  rate_plan_id: string;
  check_in: string;
  check_out: string;
  nights: number;
  rooms: number;
  adults: number;
  children: number;
  guest_name: string;
  guest_email: string | null;
  guest_phone: string;
  guest_country: string;
  guest_arrival_time: string;
  guest_requests: string;
  status: string;
  price: PriceBreakdown;
  rate_plan_snapshot: {
    paymentChoice?: PaymentChoice | null;
    roomIds?: string[];
    roomLabels?: string[];
  } | null;
  source: string;
}

const STAFF_RESERVATION_COLUMNS = `
  id, reference, category_id, room_id, rate_plan_id, check_in::text AS check_in,
  check_out::text AS check_out, nights, rooms, adults, children, guest_name,
  guest_email, guest_phone, guest_country, guest_arrival_time, guest_requests,
  status, price, source`;

export interface RescheduleResult {
  id: string;
  reference: string;
  status: string;
  /** True only when the new dates were committed by this call. */
  applied: boolean;
  /** True when the requested dates already were the reservation's dates. */
  replay: boolean;
  /** Sellable for the new dates (preview signal; apply rechecks under lock). */
  available: boolean;
  oldCheckIn: string;
  oldCheckOut: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  oldPrice: PriceBreakdown;
  newPrice: PriceBreakdown;
}

function assertReschedulable(row: StaffReservationRow): void {
  if (!(RESCHEDULABLE_STATUSES as readonly string[]).includes(row.status)) {
    fail(409, "not_reschedulable");
  }
  // A stay that has already started cannot be moved by reschedule;
  // extending an in-house stay is a different operation.
  if (row.check_in < todayUtc()) fail(409, "not_reschedulable");
}

async function roomFreeForReschedule(
  db: DbLike,
  row: StaffReservationRow,
  checkIn: string,
  checkOut: string,
): Promise<boolean> {
  const assigned = await assignedRoomsForReservation(db, row.id);
  const roomIds = assigned.length
    ? assigned.map((room) => room.id)
    : row.room_id
      ? [row.room_id]
      : [];
  try {
    for (const roomId of roomIds) {
      await assertRoomAvailable(db, row.category_id, roomId, checkIn, checkOut, row.id);
    }
    return true;
  } catch (error) {
    if (error instanceof BookingError && error.code === "room_unavailable") return false;
    throw error;
  }
}

/**
 * Reschedule, ported from the legacy reschedule_reservation RPC plus
 * its preview step. Staff may preview (confirm=false) because that only
 * reprices and reports availability without writing. Applying new dates is
 * an admin-only correction to customer-supplied data and runs in one
 * transaction under the category advisory lock (documented lock order:
 * category, then the reservation row): admin role rechecked, status must be blocking and the
 * stay not yet started, repriced with the booking's own rate plan even if
 * deactivated (snapshot terms stay frozen), availability and any assigned
 * room rechecked excluding the reservation itself, then dates/nights/price,
 * audit, and the dates_changed email intent commit together. Payments are
 * kept as recorded; a price drop does not auto-refund.
 */
export async function rescheduleReservation(
  pool: Pool,
  input: {
    reservationId: string;
    actorId: string;
    checkIn: string;
    checkOut: string;
    confirm: boolean;
  },
): Promise<RescheduleResult> {
  if (!input.confirm) {
    const found = await pool.query<StaffReservationRow>(
      `SELECT ${STAFF_RESERVATION_COLUMNS} FROM reservations WHERE id = $1`,
      [input.reservationId],
    );
    const row = found.rows[0];
    if (!row) fail(404, "reservation_not_found");
    const current = row as StaffReservationRow;
    assertReschedulable(current);
    const base = {
      id: current.id,
      reference: current.reference,
      status: current.status,
      applied: false,
      oldCheckIn: current.check_in,
      oldCheckOut: current.check_out,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      oldPrice: current.price,
    };
    if (input.checkIn === current.check_in && input.checkOut === current.check_out) {
      return {
        ...base,
        replay: true,
        available: true,
        nights: current.nights,
        newPrice: current.price,
      };
    }
    const quoted = await quoteStay(
      pool,
      {
        categoryId: current.category_id,
        ratePlanId: current.rate_plan_id,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        rooms: current.rooms,
        adults: current.adults,
        children: current.children,
        paymentChoice: current.rate_plan_snapshot?.paymentChoice ?? undefined,
      },
      { includeInactiveRate: true, includeTestData: true },
    );
    const availableRooms = await availableRoomsForStay(
      pool,
      current.category_id,
      input.checkIn,
      input.checkOut,
      { excludeReservationId: current.id },
    );
    const roomFree = await roomFreeForReschedule(pool, current, input.checkIn, input.checkOut);
    return {
      ...base,
      replay: false,
      available: availableRooms >= current.rooms && roomFree,
      nights: nightsBetween(input.checkIn, input.checkOut),
      newPrice: quoted.price,
    };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await assertAdminActor(client, input.actorId);
    const probe = await client.query<{ category_id: string }>(
      `SELECT category_id FROM reservations WHERE id = $1`,
      [input.reservationId],
    );
    if (!probe.rows[0]) fail(404, "reservation_not_found");
    await lockReservationCategory(client, probe.rows[0]?.category_id as string);
    const locked = await client.query<StaffReservationRow>(
      `SELECT ${STAFF_RESERVATION_COLUMNS} FROM reservations WHERE id = $1 FOR UPDATE`,
      [input.reservationId],
    );
    const row = locked.rows[0] as StaffReservationRow;
    assertReschedulable(row);
    const base = {
      id: row.id,
      reference: row.reference,
      status: row.status,
      oldCheckIn: row.check_in,
      oldCheckOut: row.check_out,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      oldPrice: row.price,
    };
    if (input.checkIn === row.check_in && input.checkOut === row.check_out) {
      await client.query("COMMIT");
      return {
        ...base,
        applied: false,
        replay: true,
        available: true,
        nights: row.nights,
        newPrice: row.price,
      };
    }
    await pruneExpiredHolds(client, row.category_id);
    const quoted = await quoteStay(
      client,
      {
        categoryId: row.category_id,
        ratePlanId: row.rate_plan_id,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        rooms: row.rooms,
        adults: row.adults,
        children: row.children,
        paymentChoice: row.rate_plan_snapshot?.paymentChoice ?? undefined,
      },
      { lock: true, includeInactiveRate: true, includeTestData: true },
    );
    const availableRooms = await availableRoomsForStay(
      client,
      row.category_id,
      input.checkIn,
      input.checkOut,
      { excludeReservationId: row.id },
    );
    if (availableRooms < row.rooms) fail(409, "sold_out");
    if (!(await roomFreeForReschedule(client, row, input.checkIn, input.checkOut))) {
      fail(409, "room_unavailable");
    }
    const nights = nightsBetween(input.checkIn, input.checkOut);
    try {
      await client.query(
        `UPDATE reservations
            SET check_in = $2, check_out = $3, nights = $4, price = $5,
                updated_at = now()
          WHERE id = $1`,
        [row.id, input.checkIn, input.checkOut, nights, JSON.stringify(quoted.price)],
      );
    } catch (error) {
      // The room exclusion constraint is the backstop against a concurrent
      // room assignment that did not take the category lock.
      if ((error as { code?: string }).code === "23P01") fail(409, "room_unavailable");
      throw error;
    }
    await audit(client, input.actorId, "reservation.rescheduled", row.id, {
      adminException: true,
      actorRole: "admin",
      customerDataFields: ["checkIn", "checkOut"],
      old: {
        checkIn: row.check_in,
        checkOut: row.check_out,
        totalMinor: row.price?.totalMinor ?? null,
      },
      new: {
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        totalMinor: quoted.price.totalMinor,
      },
    });
    await enqueueReservationEmails(client, "dates_changed", {
      id: row.id,
      reference: row.reference,
      guestName: row.guest_name,
      guestEmail: row.guest_email ?? "",
      roomName: quoted.category.name,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      nights,
      adults: row.adults,
      children: row.children,
      rooms: row.rooms,
      status: row.status,
      totalMinor: quoted.price.totalMinor,
      currency: quoted.price.currency,
      source: row.source,
      price: quoted.price,
      ratePlanSnapshot: {
        name: quoted.plan.name,
        cancellation: quoted.plan.cancellation,
        payment: snapshotPayment(quoted.plan, row.rate_plan_snapshot?.paymentChoice ?? undefined),
        paymentChoice: row.rate_plan_snapshot?.paymentChoice ?? null,
        depositPercent: effectiveDepositPercent(quoted.category, quoted.plan),
        pricingMode: quoted.price.pricingMode ?? "room",
        perPersonRateMinor: quoted.price.perPersonRateMinor ?? 0,
        occupancyRates: quoted.price.occupancyRates ?? {},
        guestsPerRoom: quoted.price.guestsPerRoom ?? [],
        ...snapshotDiscount(quoted.price),
        categoryId: row.category_id,
        roomIds: row.rate_plan_snapshot?.roomIds ?? [],
        roomLabels: row.rate_plan_snapshot?.roomLabels ?? [],
      },
      checkInTime: quoted.settings.check_in_time,
      checkOutTime: quoted.settings.check_out_time,
      contactEmail: quoted.settings.contact_email,
      contactPhone: quoted.settings.contact_phone,
      oldCheckIn: row.check_in,
      oldCheckOut: row.check_out,
      oldTotalMinor: row.price?.totalMinor ?? null,
    });
    await client.query("COMMIT");
    return {
      ...base,
      applied: true,
      replay: false,
      available: true,
      nights,
      newPrice: quoted.price,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    rethrowInventoryConflict(error);
  } finally {
    client.release();
  }
}

export type GuestDetailsPatch = { [K in keyof GuestInput]?: string | undefined };

export interface GuestDetailsResult {
  id: string;
  reference: string;
  status: string;
  replay: boolean;
  guest: GuestInput;
}

const GUEST_DETAIL_COLUMNS: Record<keyof GuestInput, string> = {
  name: "guest_name",
  email: "guest_email",
  phone: "guest_phone",
  country: "guest_country",
  nationality: "guest_nationality",
  arrivalTime: "guest_arrival_time",
  requests: "guest_requests",
};

/**
 * Admin-only correction of guest contact details. Staff may view and copy
 * customer-supplied data, but may not edit it. Terminal reservations are
 * historical records and refuse edits. Ownership (guest_user_id) never
 * moves with an email change: account linkage comes from the booking
 * session only, never from matching an email. The audit trail records
 * which fields changed, not their values, so guest PII is not duplicated
 * into audit_events. A patch that changes nothing is an idempotent no-op.
 */
export async function updateReservationGuestDetails(
  pool: Pool,
  input: { reservationId: string; actorId: string; guest: GuestDetailsPatch },
): Promise<GuestDetailsResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await assertAdminActor(client, input.actorId);
    const locked = await client.query<StaffReservationRow>(
      `SELECT ${STAFF_RESERVATION_COLUMNS} FROM reservations WHERE id = $1 FOR UPDATE`,
      [input.reservationId],
    );
    const row = locked.rows[0];
    if (!row) fail(404, "reservation_not_found");
    const current = row as StaffReservationRow;
    if ((TERMINAL_STATUSES as readonly string[]).includes(current.status)) {
      fail(409, "reservation_not_editable");
    }
    const guest: GuestInput = {
      name: current.guest_name,
      email: current.guest_email ?? "",
      phone: current.guest_phone,
      country: current.guest_country,
      arrivalTime: current.guest_arrival_time,
      requests: current.guest_requests,
    };
    const changed = (Object.keys(GUEST_DETAIL_COLUMNS) as Array<keyof GuestInput>).filter(
      (field) => input.guest[field] !== undefined && input.guest[field] !== guest[field],
    );
    if (!changed.length) {
      await client.query("COMMIT");
      return {
        id: current.id,
        reference: current.reference,
        status: current.status,
        replay: true,
        guest,
      };
    }
    for (const field of changed) guest[field] = input.guest[field] as string;
    const sets = changed.map((field, index) => `${GUEST_DETAIL_COLUMNS[field]} = $${index + 2}`);
    await client.query(
      `UPDATE reservations SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`,
      [current.id, ...changed.map((field) => guest[field])],
    );
    await audit(client, input.actorId, "reservation.guest_details_updated", current.id, {
      adminException: true,
      actorRole: "admin",
      customerDataFields: changed,
      fields: changed,
      emailChanged: changed.includes("email"),
    });
    await client.query("COMMIT");
    return {
      id: current.id,
      reference: current.reference,
      status: current.status,
      replay: false,
      guest,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

import type {
  BookingData,
  Hold,
  InventoryBlock,
  PhysicalRoom,
  ISODate,
  PriceBreakdown,
  RatePlan,
  Reservation,
  PaymentChoice,
  ReservationStatus,
  RoomCategory,
} from "./types";

/** Standard hotel interval: check-in inclusive, check-out exclusive. */
export function rangesOverlap(aIn: ISODate, aOut: ISODate, bIn: ISODate, bOut: ISODate): boolean {
  return aIn < bOut && bIn < aOut;
}

export function nightsBetween(checkIn: ISODate, checkOut: ISODate): number {
  const a = new Date(checkIn + "T00:00:00Z").getTime();
  const b = new Date(checkOut + "T00:00:00Z").getTime();
  return Math.round((b - a) / 86400000);
}

export function eachNight(checkIn: ISODate, checkOut: ISODate): ISODate[] {
  const out: ISODate[] = [];
  const n = nightsBetween(checkIn, checkOut);
  for (let i = 0; i < n; i++) out.push(addCalendarDays(checkIn, i));
  return out;
}

/** Hotel business date: Africa/Cairo, regardless of visitor/server zone. */
export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Date-only arithmetic independent of the visitor's time zone. */
export function addCalendarDays(date: ISODate, days: number): ISODate {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Keep a stay range valid when check-in moves: a check-out on/before the new
 * check-in (or unset) rolls to the next day, so the form never sits in an
 * invalid state waiting for a manual correction. A still-valid check-out is
 * left untouched, preserving the guest's chosen length of stay.
 */
export function checkoutAfterCheckInChange(checkIn: ISODate, checkOut: ISODate): ISODate {
  if (!checkIn) return checkOut;
  return checkOut > checkIn ? checkOut : addCalendarDays(checkIn, 1);
}

/** Public calendars expose counts only, never guest details. */
export function calendarAvailability(
  data: BookingData,
  categoryId: string,
  date: ISODate,
  now = Date.now(),
): number {
  return categoryAvailability(data, categoryId, date, addCalendarDays(date, 1), now);
}

export function calendarBookedRooms(data: BookingData, categoryId: string, date: ISODate): number {
  return data.reservations
    .filter(
      (res) =>
        res.categoryId === categoryId &&
        BLOCKING_STATUSES.includes(res.status) &&
        rangesOverlap(res.checkIn, res.checkOut, date, addCalendarDays(date, 1)),
    )
    .reduce((total, res) => total + res.rooms, 0);
}

export function calendarStayAvailable(
  data: BookingData,
  categoryId: string,
  checkIn: ISODate,
  checkOut: ISODate,
  rooms = 1,
  now = Date.now(),
): boolean {
  return (
    checkIn >= todayISO() &&
    checkOut > checkIn &&
    nightsBetween(checkIn, checkOut) <= 60 &&
    categoryAvailability(data, categoryId, checkIn, checkOut, now) >= rooms
  );
}

/** A room can be sold only when active and in service (maintenance/out-of-service rooms are excluded). */
export function isSellableRoom(room: { active: boolean; status?: string }): boolean {
  return room.active && (room.status ?? "in_service") === "in_service";
}

export function minOccupancyFor(
  category: Pick<RoomCategory, "name" | "minOccupancy" | "maxOccupancy">,
): number {
  if (Number.isInteger(category.minOccupancy) && (category.minOccupancy ?? 0) >= 1) {
    return category.minOccupancy as number;
  }
  return category.name.en.trim().toLowerCase() === "triple" || category.maxOccupancy === 3 ? 2 : 1;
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

export function hasSellableRate(plan: RatePlan): boolean {
  return (
    plan.nightlyRateMinor > 0 ||
    (plan.perPersonRateMinor ?? 0) > 0 ||
    Object.values(plan.occupancyRates ?? {}).some((rate) => (rate ?? 0) > 0)
  );
}

export function roomNightlyRateFor(ratePlan: RatePlan, date: ISODate, occupancy: number): number {
  const season = (ratePlan.seasonalRates ?? []).find((s) => s.start <= date && date < s.end);
  const key = String(occupancy) as "1" | "2" | "3";
  const seasonalOccupancy = season?.occupancyRates?.[key];
  if (seasonalOccupancy && seasonalOccupancy > 0) return seasonalOccupancy;
  // A season covering the night wins over the base occupancy table: the
  // dashboard seasonal editor sets a nightly or per-person price, and it
  // must raise the booking price for Eid/season dates.
  if (season) {
    if (season.perPersonRateMinor && season.perPersonRateMinor > 0)
      return season.perPersonRateMinor * occupancy;
    if (season.nightlyRateMinor > 0) return season.nightlyRateMinor;
  }
  const explicit = ratePlan.occupancyRates?.[key];
  if (explicit && explicit > 0) return explicit;
  if (ratePlan.pricingMode === "per_person") {
    const perPerson =
      season?.perPersonRateMinor && season.perPersonRateMinor > 0
        ? season.perPersonRateMinor
        : season && season.nightlyRateMinor > 0 && (ratePlan.perPersonRateMinor ?? 0) <= 0
          ? season.nightlyRateMinor
          : (ratePlan.perPersonRateMinor ?? 0);
    return perPerson * occupancy;
  }
  return season ? season.nightlyRateMinor : ratePlan.nightlyRateMinor;
}

/** Nightly rate for a date: a seasonal price when one covers the date, else the base rate. */
export function nightlyRateFor(ratePlan: RatePlan, date: ISODate): number {
  const season = (ratePlan.seasonalRates ?? []).find((s) => s.start <= date && date < s.end);
  return season ? season.nightlyRateMinor : ratePlan.nightlyRateMinor;
}

/**
 * Category discount for one night: the percent applies only when the
 * night's own date lies inside the exact inclusive window
 * [discountStartDate, discountEndDate]. Zero outside it.
 */
export function discountPercentForNight(category: RoomCategory, date: ISODate): number {
  const percent = category.discountPercent ?? 0;
  if (
    percent <= 0 ||
    percent > 100 ||
    !category.discountStartDate ||
    !category.discountEndDate ||
    category.discountEndDate < category.discountStartDate
  )
    return 0;
  return category.discountStartDate <= date && date <= category.discountEndDate ? percent : 0;
}

export function discountedRateMinor(originalRateMinor: number, percent: number): number {
  return Math.round((originalRateMinor * (100 - percent)) / 100);
}

/**
 * Nightly price to present as the headline rate today. A future discount is
 * advertised by its badge, but does not lower today's headline price.
 */
export function headlineNightlyRateMinor(
  category: RoomCategory,
  originalRateMinor: number,
  today: ISODate = todayISO(),
): number {
  return discountedRateMinor(originalRateMinor, discountPercentForNight(category, today));
}

/**
 * The discount to advertise on the website: configured and not yet ended
 * (today is Cairo business date). Null when there is nothing truthful to
 * show, so a finished discount never keeps a badge.
 */
export function advertisedDiscount(
  category: RoomCategory,
  today: ISODate = todayISO(),
): { percent: number; start: ISODate; end: ISODate } | null {
  const percent = category.discountPercent ?? 0;
  if (
    percent <= 0 ||
    percent > 100 ||
    !category.discountStartDate ||
    !category.discountEndDate ||
    category.discountEndDate < category.discountStartDate ||
    category.discountEndDate < today
  )
    return null;
  return { percent, start: category.discountStartDate, end: category.discountEndDate };
}

/** Does a manual closure cover this physical room? */
export function closureCoversRoom(
  block: InventoryBlock,
  room: Pick<PhysicalRoom, "id" | "categoryId">,
): boolean {
  const scope = block.scope ?? "room";
  if (scope === "all") return true;
  if (scope === "category") return block.categoryId === room.categoryId;
  return block.roomId === room.id;
}

/** Statuses that block inventory. */
export const BLOCKING_STATUSES: ReservationStatus[] = ["pending", "awaiting_payment", "confirmed"];

/**
 * Pending classification for staff work queues: a reservation is pending
 * while it still needs a payment or confirmation decision. That covers
 * a fresh request, one waiting on its payment deadline, and one whose
 * payment failed and can be retried. Confirmed and terminal statuses
 * (cancelled, expired, refund pending/done) are never pending.
 */
export const PENDING_RESERVATION_STATUSES: ReservationStatus[] = [
  "pending",
  "awaiting_payment",
  "payment_failed",
];

export function isPendingReservationStatus(status: ReservationStatus): boolean {
  return PENDING_RESERVATION_STATUSES.includes(status);
}

/**
 * Soft-archive capability: only a finished, unpaid reservation may be
 * archived. Live or confirmed bookings and anything with a payment
 * record stay in the working lists; archiving never deletes the row.
 */
export const ARCHIVABLE_RESERVATION_STATUSES: ReservationStatus[] = [
  "cancelled",
  "expired",
  "payment_failed",
];

export function canArchiveReservation(
  reservation: Pick<Reservation, "status" | "archivedAt">,
  paymentCount: number,
): boolean {
  return (
    !reservation.archivedAt &&
    paymentCount === 0 &&
    ARCHIVABLE_RESERVATION_STATUSES.includes(reservation.status)
  );
}

/** Valid reservation state transitions (centralized state machine). */
export const TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  pending: ["awaiting_payment", "confirmed", "cancelled", "expired"],
  awaiting_payment: ["confirmed", "payment_failed", "cancelled", "expired"],
  payment_failed: ["awaiting_payment", "cancelled", "expired"],
  confirmed: ["cancelled", "refund_pending"],
  cancelled: [],
  expired: [],
  refund_pending: ["refunded"],
  refunded: [],
};

export function canTransition(from: ReservationStatus, to: ReservationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Remove expired holds (opportunistic cleanup, not timer-based). */
export function pruneHolds(data: BookingData, now = Date.now()): BookingData {
  const holds = data.holds.filter((h) => h.expiresAt > now && !h.reservationId);
  return holds.length === data.holds.length ? data : { ...data, holds };
}

/** Physical rooms of a category free for [checkIn, checkOut). */
export function availableRooms(
  data: BookingData,
  categoryId: string,
  checkIn: ISODate,
  checkOut: ISODate,
  now = Date.now(),
): string[] {
  const rooms = data.rooms.filter((r) => r.categoryId === categoryId && isSellableRoom(r));
  return rooms
    .filter((room) => {
      const blockedByBlock = data.blocks.some(
        (b) => closureCoversRoom(b, room) && rangesOverlap(b.start, b.end, checkIn, checkOut),
      );
      if (blockedByBlock) return false;
      const blockedByReservation = data.reservations.some(
        (res) =>
          res.roomId === room.id &&
          BLOCKING_STATUSES.includes(res.status) &&
          rangesOverlap(res.checkIn, res.checkOut, checkIn, checkOut),
      );
      return !blockedByReservation;
    })
    .map((r) => r.id);
}

/**
 * Category-level availability: how many rooms of this category can still be
 * sold for the range, accounting for unassigned reservations, holds and blocks.
 */
export function categoryAvailability(
  data: BookingData,
  categoryId: string,
  checkIn: ISODate,
  checkOut: ISODate,
  now = Date.now(),
): number {
  const total = data.rooms.filter((r) => r.categoryId === categoryId && isSellableRoom(r)).length;
  if (total === 0 || checkOut <= checkIn) return 0;
  // Worst case per night: unassigned/assigned reservations + holds vs. free rooms.
  const nights = eachNight(checkIn, checkOut);
  let minFree = total;
  for (const night of nights) {
    const next = addCalendarDays(night, 1);
    const resCount = data.reservations
      .filter(
        (res) =>
          res.categoryId === categoryId &&
          BLOCKING_STATUSES.includes(res.status) &&
          rangesOverlap(res.checkIn, res.checkOut, night, next),
      )
      .reduce((s, r) => s + r.rooms, 0);
    const holdCount = data.holds
      .filter(
        (h) =>
          !h.reservationId &&
          h.categoryId === categoryId &&
          h.expiresAt > now &&
          rangesOverlap(h.checkIn, h.checkOut, night, next),
      )
      .reduce((s, h) => s + h.rooms, 0);
    const blockedRooms = new Set(
      data.rooms
        .filter(
          (r) =>
            r.categoryId === categoryId &&
            isSellableRoom(r) &&
            data.blocks.some(
              (b) => closureCoversRoom(b, r) && rangesOverlap(b.start, b.end, night, next),
            ),
        )
        .map((r) => r.id),
    );
    // An assigned reservation and a maintenance block on the same room consume one room, not two.
    const overlapCount = new Set(
      data.reservations
        .filter(
          (res) =>
            res.categoryId === categoryId &&
            res.roomId &&
            blockedRooms.has(res.roomId) &&
            BLOCKING_STATUSES.includes(res.status) &&
            rangesOverlap(res.checkIn, res.checkOut, night, next),
        )
        .map((res) => res.roomId),
    ).size;
    minFree = Math.min(minFree, total - resCount - holdCount - blockedRooms.size + overlapCount);
  }
  return Math.max(0, minFree);
}

export interface QuoteInput {
  category: RoomCategory;
  ratePlan: RatePlan;
  checkIn: ISODate;
  checkOut: ISODate;
  rooms: number;
  adults: number;
  children: number;
  taxPercent: number;
  serviceFeeMinor: number;
  paymentChoice?: PaymentChoice;
}

export type QuoteResult = { ok: true; price: PriceBreakdown } | { ok: false; error: string };

/** Room percentage wins; legacy rate-plan percentage is the fallback. */
export function effectiveDepositPercent(category: RoomCategory, ratePlan: RatePlan): number {
  return category.depositPercent && category.depositPercent > 0
    ? category.depositPercent
    : ratePlan.depositPercent;
}

export function isDepositReservation(
  reservation: Pick<Reservation, "price" | "ratePlanSnapshot">,
): boolean {
  return (
    reservation.ratePlanSnapshot.payment === "deposit" &&
    reservation.price.depositMinor > 0 &&
    reservation.price.depositMinor < reservation.price.totalMinor
  );
}

/**
 * People who have actually covered the deposit: a partial-deposit booking
 * that is still operational and whose settled net receipts (payments minus
 * completed refunds) reach the frozen deposit amount. Choosing deposit, or
 * paying only part of it, is not enough for the deposit-paid tab.
 */
/**
 * People still waiting to pay the deposit: a partial-deposit booking that
 * is still operational (including a failed payment attempt they can retry)
 * whose settled net receipts have not covered the frozen deposit yet.
 * This is the exact complement of the deposit-paid tab for live bookings.
 */
export function isDepositAwaitingReservation(
  reservation: Pick<Reservation, "price" | "ratePlanSnapshot" | "status">,
  netPaidMinor: number,
): boolean {
  return (
    isDepositReservation(reservation) &&
    [...BLOCKING_STATUSES, "payment_failed" as const].includes(reservation.status) &&
    Number.isSafeInteger(netPaidMinor) &&
    netPaidMinor < reservation.price.depositMinor
  );
}

export function isDepositPaidReservation(
  reservation: Pick<Reservation, "price" | "ratePlanSnapshot" | "status">,
  netPaidMinor: number,
): boolean {
  return (
    isDepositReservation(reservation) &&
    BLOCKING_STATUSES.includes(reservation.status) &&
    Number.isSafeInteger(netPaidMinor) &&
    netPaidMinor >= reservation.price.depositMinor
  );
}

/**
 * The Deposits workspace: the deposit is covered and money is still owed.
 * Once the remaining balance is collected the guest is paid in full and
 * leaves this list, even though the reservation itself stays confirmed.
 */
export function isDepositBalanceReservation(
  reservation: Pick<Reservation, "price" | "ratePlanSnapshot" | "status">,
  netPaidMinor: number,
): boolean {
  return (
    isDepositPaidReservation(reservation, netPaidMinor) &&
    netPaidMinor < reservation.price.totalMinor
  );
}

export function isPaidInFullReservation(
  reservation: Pick<Reservation, "price" | "status">,
  netPaidMinor: number,
): boolean {
  return (
    BLOCKING_STATUSES.includes(reservation.status) &&
    Number.isSafeInteger(netPaidMinor) &&
    reservation.price.totalMinor > 0 &&
    netPaidMinor >= reservation.price.totalMinor
  );
}

/** Earliest sellable stay, using search inventory and pricing checks. */
export function nearestAvailableStay(
  data: BookingData,
  {
    adults = 2,
    children = 0,
    rooms = 1,
    nights = 1,
    start = todayISO(),
    horizonDays = 365,
  }: {
    adults?: number;
    children?: number;
    rooms?: number;
    nights?: number;
    start?: ISODate;
    horizonDays?: number;
  } = {},
  now = Date.now(),
): { checkIn: ISODate; checkOut: ISODate } | null {
  if (adults < 1 || children < 0 || rooms < 1 || rooms > 10 || nights < 1 || nights > 60)
    return null;
  const first = start < todayISO() ? todayISO() : start;
  const categories = data.categories.filter(
    (category) =>
      category.active !== false &&
      guestsPerRoomDistribution(
        adults + children,
        rooms,
        minOccupancyFor(category),
        category.maxOccupancy,
      ) !== null,
  );
  for (let offset = 0; offset <= horizonDays; offset++) {
    const checkIn = addCalendarDays(first, offset);
    const checkOut = addCalendarDays(checkIn, nights);
    if (
      categories.some(
        (category) =>
          categoryAvailability(data, category.id, checkIn, checkOut, now) >= rooms &&
          data.ratePlans.some(
            (ratePlan) =>
              ratePlan.categoryId === category.id &&
              ratePlan.active !== false &&
              quote({
                category,
                ratePlan,
                checkIn,
                checkOut,
                adults,
                children,
                rooms,
                taxPercent: data.settings.taxPercent,
                serviceFeeMinor: data.settings.serviceFeeMinor,
              }).ok,
          ),
      )
    )
      return { checkIn, checkOut };
  }
  return null;
}

/**
 * Dates for the booking page's automatic first search: the nearest sellable
 * stay within 30 days when inventory exists, otherwise the Cairo business date and the next
 * day so the page still opens searched with an honest no-results state
 * instead of blank dates waiting for a manual submit.
 */
export function firstLoadStay(
  data: BookingData,
  guests: { adults?: number; children?: number; rooms?: number } = {},
  now = Date.now(),
): { checkIn: ISODate; checkOut: ISODate } {
  const suggested = nearestAvailableStay(data, { ...guests, horizonDays: 30 }, now);
  if (suggested) return suggested;
  const checkIn = todayISO(new Date(now));
  return { checkIn, checkOut: addCalendarDays(checkIn, 1) };
}

/** Centralized pricing engine — all totals derive from stored data, never UI fields. */
export function quote(input: QuoteInput): QuoteResult {
  const {
    category,
    ratePlan,
    checkIn,
    checkOut,
    rooms,
    adults,
    children,
    taxPercent,
    serviceFeeMinor,
  } = input;
  if (!checkIn || !checkOut || checkOut <= checkIn) return { ok: false, error: "invalid_dates" };
  if (checkIn < todayISO()) return { ok: false, error: "past_dates" };
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1 || nights > 60) return { ok: false, error: "invalid_dates" };
  if (nights < (ratePlan.minNights ?? 1) || nights > (ratePlan.maxNights ?? 60))
    return { ok: false, error: "stay_length" };
  if (rooms < 1 || rooms > 10) return { ok: false, error: "invalid_rooms" };
  const guests = adults + children;
  const guestsPerRoom = guestsPerRoomDistribution(
    guests,
    rooms,
    minOccupancyFor(category),
    category.maxOccupancy,
  );
  if (adults < 1 || children < 0 || !guestsPerRoom) return { ok: false, error: "occupancy" };
  if (ratePlan.categoryId !== category.id || ratePlan.active === false)
    return { ok: false, error: "invalid_rate" };
  if (
    !Number.isSafeInteger(ratePlan.nightlyRateMinor) ||
    ratePlan.nightlyRateMinor < 0 ||
    !Number.isSafeInteger(ratePlan.perPersonRateMinor ?? 0) ||
    (ratePlan.perPersonRateMinor ?? 0) < 0 ||
    !hasSellableRate(ratePlan) ||
    (ratePlan.pricingMode === "per_person" &&
      (ratePlan.perPersonRateMinor ?? 0) <= 0 &&
      !Object.values(ratePlan.occupancyRates ?? {}).some((rate) => (rate ?? 0) > 0))
  )
    return { ok: false, error: "invalid_rate" };
  if (
    !Number.isFinite(taxPercent) ||
    taxPercent < 0 ||
    !Number.isSafeInteger(serviceFeeMinor) ||
    serviceFeeMinor < 0
  )
    return { ok: false, error: "invalid_rate" };
  if (
    !["pay_at_property", "deposit", "full_prepay"].includes(ratePlan.payment) ||
    (category.depositPercent !== undefined &&
      (!Number.isFinite(category.depositPercent) ||
        category.depositPercent < 0 ||
        category.depositPercent > 100)) ||
    (category.discountPercent !== undefined &&
      (!Number.isFinite(category.discountPercent) ||
        category.discountPercent < 0 ||
        category.discountPercent > 100 ||
        (category.discountPercent > 0 &&
          (!category.discountStartDate ||
            !category.discountEndDate ||
            category.discountEndDate < category.discountStartDate)))) ||
    ((ratePlan.payment === "deposit" || input.paymentChoice === "deposit") &&
      (!Number.isFinite(effectiveDepositPercent(category, ratePlan)) ||
        effectiveDepositPercent(category, ratePlan) <= 0 ||
        effectiveDepositPercent(category, ratePlan) > 100))
  )
    return { ok: false, error: "invalid_rate" };

  const nightly = eachNight(checkIn, checkOut).map((date) => {
    const originalRoomRates = guestsPerRoom.map((occupancy) =>
      roomNightlyRateFor(ratePlan, date, occupancy),
    );
    const originalTotalRateMinor = originalRoomRates.reduce((sum, rate) => sum + rate, 0);
    const percent = discountPercentForNight(category, date);
    const totalRateMinor =
      percent > 0 ? discountedRateMinor(originalTotalRateMinor, percent) : originalTotalRateMinor;
    return percent > 0
      ? {
          date,
          rateMinor: Math.round(totalRateMinor / rooms),
          totalRateMinor,
          originalRateMinor: Math.round(originalTotalRateMinor / rooms),
          originalTotalRateMinor,
          guestsPerRoom,
          discountPercent: percent,
        }
      : {
          date,
          rateMinor: Math.round(totalRateMinor / rooms),
          totalRateMinor,
          guestsPerRoom,
        };
  });
  if (
    !nightly.every(
      (n) =>
        Number.isSafeInteger(n.rateMinor) &&
        n.rateMinor >= 0 &&
        Number.isSafeInteger(n.totalRateMinor) &&
        (n.originalTotalRateMinor ?? n.totalRateMinor ?? 0) > 0,
    )
  )
    return { ok: false, error: "invalid_rate" };
  const originalSubtotalMinor = nightly.reduce(
    (s, n) => s + (n.originalTotalRateMinor ?? n.totalRateMinor ?? n.rateMinor * rooms),
    0,
  );
  const subtotalMinor = nightly.reduce((s, n) => s + (n.totalRateMinor ?? n.rateMinor * rooms), 0);
  const discountMinor = originalSubtotalMinor - subtotalMinor;
  const taxMinor = Math.round((subtotalMinor * taxPercent) / 100);
  const feesMinor = serviceFeeMinor * rooms;
  const totalMinor = subtotalMinor + taxMinor + feesMinor;
  const depositMinor =
    input.paymentChoice === "full"
      ? totalMinor
      : input.paymentChoice === "deposit"
        ? Math.round((totalMinor * effectiveDepositPercent(category, ratePlan)) / 100)
        : ratePlan.payment === "full_prepay"
          ? totalMinor
          : ratePlan.payment === "deposit"
            ? Math.round((totalMinor * effectiveDepositPercent(category, ratePlan)) / 100)
            : 0;
  if (
    ![subtotalMinor, taxMinor, feesMinor, totalMinor, depositMinor].every(Number.isSafeInteger) ||
    totalMinor <= 0 ||
    ((ratePlan.payment === "deposit" || input.paymentChoice === "deposit") && depositMinor <= 0)
  )
    return { ok: false, error: "invalid_rate" };
  return {
    ok: true,
    price: {
      currency: "USD",
      pricingMode: ratePlan.pricingMode ?? "room",
      perPersonRateMinor: ratePlan.perPersonRateMinor ?? 0,
      occupancyRates: ratePlan.occupancyRates ?? {},
      guests,
      rooms,
      guestsPerRoom,
      nightly,
      ...(discountMinor > 0
        ? {
            originalSubtotalMinor,
            discountMinor,
            discountPercent: category.discountPercent ?? 0,
            discountStartDate: category.discountStartDate as ISODate,
            discountEndDate: category.discountEndDate as ISODate,
          }
        : {}),
      subtotalMinor,
      taxPercent,
      taxMinor,
      feesMinor,
      totalMinor,
      depositMinor,
      balanceMinor: totalMinor - depositMinor,
    },
  };
}

export function makeReference(existing: string[]): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    let ref = "SP-";
    for (let i = 0; i < 6; i++) ref += chars[Math.floor(Math.random() * chars.length)];
    if (!existing.includes(ref)) return ref;
  }
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newHold(
  categoryId: string,
  checkIn: ISODate,
  checkOut: ISODate,
  rooms: number,
  holdMinutes: number,
): Hold {
  return {
    id: makeId("hold"),
    categoryId,
    checkIn,
    checkOut,
    rooms,
    expiresAt: Date.now() + holdMinutes * 60000,
    reservationId: null,
  };
}

/** Assign a free physical room to a reservation; null when none is free. */
export function assignRoom(data: BookingData, reservation: Reservation): string | null {
  const free = availableRooms(
    data,
    reservation.categoryId,
    reservation.checkIn,
    reservation.checkOut,
  );
  return free[0] ?? null;
}

/** Minor units → major units string for Intl formatting. */
export function minorToMajor(minor: number): number {
  return minor / 100;
}

export type BookingVisibilityIssue = "inactive" | "test_data" | "no_rate" | "no_rooms";

/** Why a room type is (not) offered on the public booking page. Empty list = shown to guests. */
export function bookingVisibilityIssues(
  data: BookingData,
  categoryId: string,
): BookingVisibilityIssue[] {
  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) return ["inactive", "no_rate", "no_rooms"];
  const issues: BookingVisibilityIssue[] = [];
  if (category.active === false) issues.push("inactive");
  if (category.isTest) issues.push("test_data");
  if (
    !data.ratePlans.some(
      (p) => p.categoryId === categoryId && p.active !== false && !p.isTest && hasSellableRate(p),
    )
  )
    issues.push("no_rate");
  if (!data.rooms.some((r) => r.categoryId === categoryId && isSellableRoom(r)))
    issues.push("no_rooms");
  return issues;
}

/**
 * When every in-service room of a type is closed by a block today, the first date a guest can check in
 * (exclusive block end). Null when at least one room is open today or the type has no sellable room.
 */
export function closedUntil(
  data: BookingData,
  categoryId: string,
  today: ISODate = todayISO(),
): ISODate | null {
  const rooms = data.rooms.filter((r) => r.categoryId === categoryId && isSellableRoom(r));
  if (rooms.length === 0) return null;
  let earliest: ISODate | null = null;
  for (const room of rooms) {
    let free = today;
    for (let guard = 0; guard < 1000; guard++) {
      const covering = data.blocks.find(
        (b) => closureCoversRoom(b, room) && b.start <= free && b.end > free,
      );
      if (!covering) break;
      free = covering.end;
    }
    if (free === today) return null;
    if (!earliest || free < earliest) earliest = free;
  }
  return earliest;
}

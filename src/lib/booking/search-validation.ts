import { nightsBetween } from "./engine";

/**
 * One message per reason a stay search cannot run. Past dates, an
 * inverted range, zero adults and too many rooms used to share a single
 * "check-out must be after check-in" line, so the guest could not tell
 * what to fix. Each issue names its field so the form can mark and
 * focus exactly that control.
 */
export type StaySearchField = "checkIn" | "checkOut" | "adults" | "children" | "rooms" | "guests";

export interface StaySearchIssue {
  field: StaySearchField;
  /** Booking-copy key with the specific message for this reason. */
  messageKey: string;
}

export interface StaySearchInput {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateStaySearch(input: StaySearchInput, today: string): StaySearchIssue[] {
  const issues: StaySearchIssue[] = [];
  const { checkIn, checkOut, adults, children, rooms } = input;

  if (!isRealDate(checkIn) || !isRealDate(checkOut)) {
    issues.push({
      field: !isRealDate(checkIn) ? "checkIn" : "checkOut",
      messageKey: "bk.search.errMissingDates",
    });
  } else {
    if (checkIn < today) {
      issues.push({ field: "checkIn", messageKey: "bk.search.errPastCheckIn" });
    }
    if (checkOut <= checkIn) {
      issues.push({ field: "checkOut", messageKey: "bk.search.errCheckoutOrder" });
    } else if (nightsBetween(checkIn, checkOut) > 60) {
      issues.push({ field: "checkOut", messageKey: "bk.search.errStayTooLong" });
    }
  }

  if (!Number.isInteger(adults) || adults < 1) {
    issues.push({ field: "adults", messageKey: "bk.search.errAdultsMin" });
  } else if (adults > 30) {
    issues.push({ field: "adults", messageKey: "bk.search.errAdultsMax" });
  }
  if (!Number.isInteger(children) || children < 0 || children > 10) {
    issues.push({ field: "children", messageKey: "bk.search.errChildrenRange" });
  }
  if (
    Number.isInteger(adults) &&
    Number.isInteger(children) &&
    adults >= 1 &&
    children >= 0 &&
    adults + children > 30
  ) {
    issues.push({ field: "guests", messageKey: "bk.search.errGuestsTotal" });
  }
  if (!Number.isInteger(rooms) || rooms < 1 || rooms > 10) {
    issues.push({ field: "rooms", messageKey: "bk.search.errRoomsRange" });
  }
  return issues;
}

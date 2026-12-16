import { describe, it, expect } from "vitest";
import { seedBookingData } from "./fixtures/booking-fixture";
import { accountBookings, filterBookings } from "@/lib/booking/guest-history";
import type { Reservation } from "@/lib/booking/types";
import { quote } from "@/lib/booking/engine";

describe("guest booking history", () => {
  // Dates are relative to today so the suite never expires: the quote
  // engine rejects check-in dates in the past.
  const day = (offset: number) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const today = day(0);
  const checkIn = day(30);
  const checkOut = day(32);
  const seed = seedBookingData();
  const category = seed.categories[1];
  const rate = seed.ratePlans[3];
  if (!category || !rate) throw new Error("Missing sample category/rate");
  const priced = quote({
    category,
    ratePlan: rate,
    checkIn,
    checkOut,
    adults: 2,
    children: 0,
    rooms: 1,
    taxPercent: 0,
    serviceFeeMinor: 0,
  });
  if (!priced.ok) throw new Error("Missing test quote");
  const base: Reservation = {
    id: "base",
    reference: "SP-BASE",
    categoryId: category.id,
    roomId: null,
    ratePlanId: rate.id,
    checkIn,
    checkOut,
    nights: 2,
    rooms: 1,
    adults: 2,
    children: 0,
    guest: {
      name: "Guest",
      email: "guest@example.com",
      phone: "",
      country: "EG",
      arrivalTime: "",
      requests: "",
    },
    status: "confirmed",
    price: priced.price,
    ratePlanSnapshot: { name: rate.name, cancellation: rate.cancellation, payment: rate.payment },
    createdAt: `${today}T10:00:00Z`,
    updatedAt: `${today}T10:00:00Z`,
    notes: "",
  };
  const rows: Reservation[] = [
    {
      ...base,
      id: "future",
      reference: "SP-FUTURE",
      guestUserId: "guest-a",
      status: "confirmed" as const,
      checkOut,
      createdAt: `${today}T10:00:00Z`,
    },
    {
      ...base,
      id: "past",
      reference: "SP-PAST",
      guestUserId: "guest-a",
      status: "confirmed" as const,
      checkOut: today,
      createdAt: `${day(-1)}T10:00:00Z`,
    },
    {
      ...base,
      id: "cancelled",
      reference: "SP-CANCELLED",
      guestUserId: "guest-a",
      status: "cancelled" as const,
      checkOut,
      createdAt: `${day(-2)}T10:00:00Z`,
    },
    { ...base, id: "other", guestUserId: "guest-b" },
    { ...base, id: "unattributed" },
  ];
  it("shows only explicitly account-linked bookings, never same-email legacy or other-account records", () => {
    expect(accountBookings(rows, "guest-a").map((row) => row.id)).toEqual([
      "future",
      "past",
      "cancelled",
    ]);
    expect(accountBookings(rows, "")).toEqual([]);
  });
  it("includes all the guest’s bookings without changing their frozen totals", () => {
    const all = accountBookings(rows, "guest-a");
    expect(filterBookings(all, "all", today)).toHaveLength(3);
    expect(all.map((row) => row.price.totalMinor)).toEqual([300000, 300000, 300000]);
  });
  it("places checked-out and cancelled bookings in history and keeps future active stays upcoming", () => {
    const all = accountBookings(rows, "guest-a");
    expect(filterBookings(all, "upcoming", today).map((row) => row.id)).toEqual(["future"]);
    expect(filterBookings(all, "history", today).map((row) => row.id)).toEqual([
      "past",
      "cancelled",
    ]);
  });
  it("searches a booking reference without losing the selected history filter", () => {
    expect(filterBookings(rows, "history", today, " sp-past ").map((row) => row.id)).toEqual([
      "past",
    ]);
    expect(filterBookings(rows, "upcoming", today, "SP-PAST")).toEqual([]);
  });
});

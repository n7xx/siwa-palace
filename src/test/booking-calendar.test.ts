import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  calendarAvailability,
  calendarBookedRooms,
  calendarStayAvailable,
  eachNight,
  todayISO,
} from "@/lib/booking/engine";
import { seedBookingData } from "./fixtures/booking-fixture";

describe("Cairo business date", () => {
  it("rolls over at Cairo midnight, not UTC", () => {
    expect(todayISO(new Date("2026-12-16T21:59:00Z"))).toBe("2026-12-16");
    expect(todayISO(new Date("2026-12-16T22:00:00Z"))).toBe("2026-12-17");
  });
});

describe("room availability calendar", () => {
  const arrival = addCalendarDays(todayISO(), 10);
  const busy = addCalendarDays(arrival, 2);
  const end = addCalendarDays(busy, 2);
  function blocked() {
    const data = seedBookingData();
    // Block every physical single room so the category is fully unavailable.
    data.blocks = [
      { id: "block", roomId: "room-sample-1", start: busy, end, reason: "Maintenance" },
      { id: "block-2", roomId: "room-sample-2", start: busy, end, reason: "Maintenance" },
    ];
    return data;
  }
  it("uses date-only arithmetic across month and leap-year boundaries", () => {
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("shows occupied nights and frees the checkout day", () => {
    const data = blocked();
    expect(calendarAvailability(data, "cat-sample-single", arrival)).toBe(2);
    expect(calendarAvailability(data, "cat-sample-single", busy)).toBe(0);
    expect(calendarAvailability(data, "cat-sample-single", end)).toBe(2);
  });
  it("allows checkout on a blocked arrival day but not crossing blocked nights", () => {
    const data = blocked();
    expect(calendarStayAvailable(data, "cat-sample-single", arrival, busy)).toBe(true);
    expect(calendarStayAvailable(data, "cat-sample-single", arrival, end)).toBe(false);
    expect(calendarStayAvailable(data, "cat-sample-single", busy, end)).toBe(false);
  });
  it("accounts for requested room count and live holds", () => {
    const data = seedBookingData();
    data.holds = [
      {
        id: "hold",
        categoryId: "cat-sample-double",
        checkIn: arrival,
        checkOut: end,
        rooms: 1,
        expiresAt: Date.now() + 60000,
        reservationId: null,
      },
    ];
    expect(calendarAvailability(data, "cat-sample-double", arrival)).toBe(2);
    expect(calendarStayAvailable(data, "cat-sample-double", arrival, end, 3)).toBe(false);
    expect(calendarAvailability(data, "cat-sample-double", arrival, Date.now() + 120000)).toBe(3);
  });
  it("does not invent availability or allow past and empty stays", () => {
    const data = seedBookingData();
    expect(calendarAvailability(data, "missing", arrival)).toBe(0);
    expect(calendarStayAvailable(data, "cat-sample-single", arrival, arrival)).toBe(false);
    expect(calendarStayAvailable(data, "cat-sample-single", "2020-01-01", "2020-01-02")).toBe(
      false,
    );
  });
  it("does not double-count overlapping blocks for a physical room", () => {
    const data = blocked();
    data.blocks.push({
      id: "second",
      roomId: "room-sample-1",
      start: busy,
      end,
      reason: "Duplicate",
    });
    expect(calendarAvailability(data, "cat-sample-single", busy)).toBe(0);
    const double = seedBookingData();
    double.blocks = data.blocks.map((block) => ({ ...block, roomId: "room-sample-3" }));
    expect(calendarAvailability(double, "cat-sample-double", busy)).toBe(2);
  });
  it("does not count reservation-linked holds a second time", () => {
    const data = seedBookingData();
    data.holds = [
      {
        id: "linked",
        categoryId: "cat-sample-single",
        checkIn: arrival,
        checkOut: end,
        rooms: 1,
        expiresAt: Date.now() + 60000,
        reservationId: "saved-reservation",
      },
    ];
    expect(calendarAvailability(data, "cat-sample-single", arrival)).toBe(2);
    expect(calendarBookedRooms(data, "cat-sample-single", arrival)).toBe(0);
  });
  it("keeps date labels exact across DST boundaries", () => {
    expect(eachNight("2026-03-28", "2026-03-31")).toEqual([
      "2026-03-28",
      "2026-03-29",
      "2026-03-30",
    ]);
  });
});

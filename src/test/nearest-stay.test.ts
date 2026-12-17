import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  firstLoadStay,
  nearestAvailableStay,
  todayISO,
} from "@/lib/booking/engine";
import { emptyBookingData } from "@/lib/booking/seed";
import { seedBookingData } from "./fixtures/booking-fixture";

describe("nearest available stay", () => {
  const start = todayISO();
  const day = (offset: number) => addCalendarDays(start, offset);
  it("starts today when sellable, not at a fixed offset", () => {
    expect(nearestAvailableStay(seedBookingData())).toEqual({ checkIn: start, checkOut: day(1) });
  });
  it("skips fully held dates and starts on the exclusive checkout day", () => {
    const data = seedBookingData();
    data.holds = data.categories.map((category) => ({
      id: category.id,
      categoryId: category.id,
      checkIn: start,
      checkOut: day(4),
      rooms: data.rooms.filter((room) => room.categoryId === category.id).length,
      expiresAt: Date.now() + 60000,
      reservationId: null,
    }));
    expect(nearestAvailableStay(data)).toEqual({ checkIn: day(4), checkOut: day(5) });
    expect(nearestAvailableStay(data, {}, Date.now() + 120000)?.checkIn).toBe(start);
  });
  it("requires uninterrupted inventory, capacity and valid rates", () => {
    const data = seedBookingData();
    data.categories = data.categories.filter((category) => category.id === "cat-sample-double");
    data.blocks = data.rooms
      .filter((room) => room.categoryId === "cat-sample-double")
      .map((room) => ({
        id: room.id,
        roomId: room.id,
        start: day(1),
        end: day(3),
        reason: "Maintenance",
      }));
    expect(nearestAvailableStay(data, { nights: 3 })).toEqual({
      checkIn: day(3),
      checkOut: day(6),
    });
    expect(nearestAvailableStay(data, { adults: 30 })).toBeNull();
    data.ratePlans = [];
    expect(nearestAvailableStay(data)).toBeNull();
  });
  it("returns no invented dates for empty or fully blocked inventory", () => {
    expect(nearestAvailableStay(emptyBookingData())).toBeNull();
    const data = seedBookingData();
    data.blocks = data.rooms.map((room) => ({
      id: room.id,
      roomId: room.id,
      start,
      end: day(370),
      reason: "Closed",
    }));
    expect(nearestAvailableStay(data)).toBeNull();
  });
});

describe("booking first-load auto search dates", () => {
  const start = todayISO();
  it("uses the nearest sellable stay when inventory exists", () => {
    expect(firstLoadStay(seedBookingData())).toEqual({
      checkIn: start,
      checkOut: addCalendarDays(start, 1),
    });
  });
  it("falls back to Cairo today and tomorrow when nothing is sellable", () => {
    expect(firstLoadStay(emptyBookingData())).toEqual({
      checkIn: start,
      checkOut: addCalendarDays(start, 1),
    });
    const blocked = seedBookingData();
    blocked.ratePlans = [];
    expect(firstLoadStay(blocked)).toEqual({
      checkIn: start,
      checkOut: addCalendarDays(start, 1),
    });
  });
});

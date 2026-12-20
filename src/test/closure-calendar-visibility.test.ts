import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categoryCalendarMonth, roomCalendarMonth } from "@/lib/booking/availability-calendar";
import { emptyBookingData } from "@/lib/booking/seed";
import type { BookingData } from "@/lib/booking/types";

describe("single-room closure visibility on the calendar", () => {
  it("marks magy 2 closed Dec 31-Jan 3 and Double partial with one closed room", () => {
    const rooms = Array.from({ length: 5 }, (_, i) => ({
      id: `magy-${i + 1}`,
      categoryId: "double",
      label: `magy ${i + 1}`,
      active: true,
      status: "in_service" as const,
      notes: "",
    }));
    const data: BookingData = {
      ...emptyBookingData(),
      categories: [
        {
          id: "double",
          name: { en: "Double", ar: "مزدوجة", fr: "", de: "", it: "", es: "", ru: "" },
          description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
          maxOccupancy: 2,
          beds: "",
          amenities: [],
          photos: [],
          active: true,
        },
      ],
      rooms,
      blocks: [
        {
          id: "closure-magy-2",
          scope: "room",
          roomId: "magy-2",
          categoryId: null,
          start: "2026-12-31",
          end: "2027-01-04",
          reason: "مانمر",
        },
      ],
    };

    const december = new Map(
      categoryCalendarMonth(data, "double", "2026-12").map((d) => [d.date, d]),
    );
    expect(december.get("2026-12-31")).toMatchObject({
      status: "partial",
      totalRooms: 5,
      freeRooms: 4,
      closedRooms: 1,
    });

    const january = new Map(
      categoryCalendarMonth(data, "double", "2027-01").map((d) => [d.date, d]),
    );
    for (const date of ["2027-01-01", "2027-01-02", "2027-01-03"]) {
      expect(january.get(date)).toMatchObject({ status: "partial", closedRooms: 1, freeRooms: 4 });
    }
    expect(january.get("2027-01-04")).toMatchObject({
      status: "available",
      closedRooms: 0,
      freeRooms: 5,
    });

    const roomDecember = new Map(
      roomCalendarMonth(data, rooms[1]!, "2026-12").map((d) => [d.date, d.status]),
    );
    const roomJanuary = new Map(
      roomCalendarMonth(data, rooms[1]!, "2027-01").map((d) => [d.date, d.status]),
    );
    expect(roomDecember.get("2026-12-31")).toBe("closed");
    expect(roomJanuary.get("2027-01-03")).toBe("closed");
    expect(roomJanuary.get("2027-01-04")).toBe("available");
  });

  it("renders an explicit closed badge and names the calendar target", () => {
    const calendar = readFileSync("src/components/admin/AvailabilityCalendar.tsx", "utf8");
    expect(calendar).toContain('data-testid="calendar-closed-badge"');
    expect(calendar).toContain("data-closed-rooms");
    expect(calendar).toContain("categoryDay.closedRooms > 0");
    expect(calendar).toContain("selectedTargetLabel");
    expect(calendar).toContain('dc("calendarClosedRooms")');
  });
});

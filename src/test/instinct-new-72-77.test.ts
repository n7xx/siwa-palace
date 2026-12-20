import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateStaySearch } from "@/lib/booking/search-validation";
import {
  categoryCalendarMonth,
  monthDates,
  roomCalendarMonth,
  shiftMonth,
} from "@/lib/booking/availability-calendar";
import { emptyBookingData } from "@/lib/booking/seed";
import type { BookingData, Reservation } from "@/lib/booking/types";

const source = (path: string) => readFileSync(path, "utf8");
const today = "2026-12-19";
const base = { checkIn: "2026-12-20", checkOut: "2026-12-22", adults: 2, children: 0, rooms: 1 };

describe("Instinct new items 72, 73, 74, 75, 77", () => {
  it("#75 gives a separate message per validation reason", () => {
    expect(validateStaySearch(base, today)).toEqual([]);
    expect(
      validateStaySearch({ ...base, checkIn: "2026-12-18" }, today).map((x) => x.messageKey),
    ).toEqual(["bk.search.errPastCheckIn"]);
    expect(
      validateStaySearch({ ...base, checkOut: "2026-12-20" }, today).map((x) => x.messageKey),
    ).toEqual(["bk.search.errCheckoutOrder"]);
    expect(validateStaySearch({ ...base, adults: 0 }, today).map((x) => x.messageKey)).toEqual([
      "bk.search.errAdultsMin",
    ]);
    expect(validateStaySearch({ ...base, adults: 31 }, today).map((x) => x.messageKey)).toContain(
      "bk.search.errAdultsMax",
    );
    expect(validateStaySearch({ ...base, children: 11 }, today).map((x) => x.messageKey)).toContain(
      "bk.search.errChildrenRange",
    );
    expect(
      validateStaySearch({ ...base, adults: 25, children: 6 }, today).map((x) => x.messageKey),
    ).toEqual(["bk.search.errGuestsTotal"]);
    expect(validateStaySearch({ ...base, rooms: 0 }, today).map((x) => x.messageKey)).toEqual([
      "bk.search.errRoomsRange",
    ]);
    expect(validateStaySearch({ ...base, checkIn: "" }, today).map((x) => x.messageKey)).toEqual([
      "bk.search.errMissingDates",
    ]);
    // Past dates and zero adults no longer share one message.
    const both = validateStaySearch({ ...base, checkIn: "2026-12-01", adults: 0 }, today);
    expect(both.map((x) => x.field)).toEqual(["checkIn", "adults"]);
    // The room page separates a missing room type from bad dates.
    const room = source("src/routes/book.room.$categoryId.tsx");
    expect(room).toContain("bk.search.errRoomNotFound");
    expect(room).not.toContain('bc("bk.search.errDates")');
  });

  it("#77 monthly calendar shows free, partial, booked, closed and out-of-service nights", () => {
    expect(monthDates("2026-02")).toHaveLength(28);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    const reservation = {
      id: "r1",
      reference: "SP-TEST01",
      categoryId: "cat1",
      roomId: "room1",
      roomIds: ["room1"],
      ratePlanId: "plan1",
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      nights: 2,
      rooms: 1,
      adults: 2,
      children: 0,
      status: "confirmed",
    } as Reservation;
    const data: BookingData = {
      ...emptyBookingData(),
      categories: [
        {
          id: "cat1",
          name: { en: "Double", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
          description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
          maxOccupancy: 2,
          beds: "",
          amenities: [],
          photos: [],
          active: true,
        },
      ],
      rooms: [
        {
          id: "room1",
          categoryId: "cat1",
          label: "101",
          active: true,
          status: "in_service",
          notes: "",
        },
        {
          id: "room2",
          categoryId: "cat1",
          label: "102",
          active: true,
          status: "in_service",
          notes: "",
        },
        {
          id: "room3",
          categoryId: "cat1",
          label: "103",
          active: true,
          status: "maintenance",
          notes: "",
        },
      ],
      reservations: [reservation],
      blocks: [
        {
          id: "b1",
          scope: "category",
          roomId: null,
          categoryId: "cat1",
          start: "2026-12-20",
          end: "2026-12-22",
          reason: "",
        },
      ],
    };
    const days = categoryCalendarMonth(data, "cat1", "2026-12");
    const byDate = new Map(days.map((d) => [d.date, d]));
    expect(byDate.get("2026-12-05")).toMatchObject({
      status: "available",
      freeRooms: 2,
      totalRooms: 2,
    });
    expect(byDate.get("2026-12-10")).toMatchObject({
      status: "partial",
      freeRooms: 1,
      bookedRooms: 1,
    });
    expect(byDate.get("2026-12-20")).toMatchObject({
      status: "closed",
      freeRooms: 0,
      closedRooms: 2,
    });
    expect(byDate.get("2026-12-05")?.outOfServiceRooms).toBe(1);

    const room1 = roomCalendarMonth(data, data.rooms[0]!, "2026-12");
    const roomByDate = new Map(room1.map((d) => [d.date, d.status]));
    expect(roomByDate.get("2026-12-05")).toBe("available");
    expect(roomByDate.get("2026-12-10")).toBe("booked");
    expect(roomByDate.get("2026-12-20")).toBe("closed");
    const room3 = roomCalendarMonth(data, data.rooms[2]!, "2026-12");
    expect(room3.every((d) => d.status === "out_of_service")).toBe(true);

    const inventory = source("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain("AvailabilityCalendar");
    const calendar = source("src/components/admin/AvailabilityCalendar.tsx");
    expect(calendar).toContain("calendarFreeDays");
    expect(calendar).toContain("onCloseRooms");
    // Dashboard uses the exact shared website /book date-picker shell:
    // one compact month, DayPicker weekday row and 2.5rem cells. The
    // two-month grid overlapped inside the dashboard panel on staging.
    expect(calendar).toContain('from "@/components/ui/calendar"');
    expect(calendar).toContain("numberOfMonths={1}");
    expect(calendar).toContain(
      "[--cell-size:2.9rem] min-[420px]:[--cell-size:3.4rem] sm:p-2 sm:[--cell-size:3.8rem]",
    );
    expect(calendar).toContain('caption_label: "text-base font-semibold tracking-tight"');
    expect(calendar).toContain('dir={lang === "ar" ? "rtl" : "ltr"}');
    expect(calendar).not.toContain("md:grid-cols-2");
    expect(calendar).not.toContain("max-w-[760px]");
    expect(calendar).not.toContain("grid grid-cols-7");
    expect(calendar).not.toContain("min-h-14");
  });

  it("#72 created user gets a named success message and a highlighted first card", () => {
    const users = source("src/routes/_authenticated/admin.users.tsx");
    expect(users).toContain("setCreatedUser");
    expect(users).toContain('role="status"');
    expect(users).toContain("data-newly-created");
    expect(users).toContain('dc("newlyCreated")');
    expect(users).toContain("a.id === createdUser?.id ? -1");
  });

  it("#73/#74 manage page sends requests, never cancels or moves dates itself", () => {
    const manage = source("src/routes/manage.tsx");
    expect(manage).toContain("apiRequestCancellation");
    expect(manage).toContain("apiPreviewDateChange");
    expect(manage).toContain("apiRequestDateChange");
    expect(manage).toContain("bk.manage.cancelConfirmBody");
    expect(manage).toContain("bk.manage.cancelRequestReceived");
    expect(manage).toContain("bk.manage.dateChangeReceived");
    expect(manage).toContain("bk.manage.priceDifference");
    // The unavailable copy promises the guest can still send the request:
    // a failed availability quote for the exact checked dates enables
    // send, and editing either date clears that checked pair.
    expect(manage).toContain("checkedUnavailableDates");
    expect(manage).toContain("isUnavailableQuoteError(error)");
    expect(manage).toContain('"stay_length"');
    expect(manage.match(/setCheckedUnavailableDates\(null\)/g)?.length).toBeGreaterThanOrEqual(4);
    for (const lang of ["ar", "de", "en", "es", "fr", "it", "ru"]) {
      expect(source(`src/lib/booking/copy-dicts/${lang}.ts`)).toContain(
        '"bk.manage.previewUnavailable"',
      );
    }
    expect(manage).not.toContain("window.confirm");
    expect(manage).not.toContain("apiCancelReservation");
    const contracts = source("src/lib/api/contracts.ts");
    expect(contracts).toContain("/public/reservations/cancellation-request");
    expect(contracts).toContain("/public/reservations/date-change-preview");
    expect(contracts).not.toContain('/public/reservations/cancel"');
    const migration = source("backend/migrations/0033_reservation_change_requests.sql");
    expect(migration).toContain("reservation_change_requests_pending_unique");
  });
});

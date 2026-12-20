import { fireEvent, render, screen } from "@testing-library/react";
import { ar } from "react-day-picker/locale/ar";
import { describe, expect, it } from "vitest";
import {
  AvailabilityMonthGrid,
  AvailabilityStatusLegend,
} from "@/components/admin/AvailabilityCalendar";
import type { CalendarDayStatus, CategoryCalendarDay } from "@/lib/booking/availability-calendar";

const LABELS: Record<CalendarDayStatus, string> = {
  available: "فاضي",
  partial: "متاح جزئيا",
  booked: "محجوز",
  closed: "مقفول",
  out_of_service: "خارج الخدمة",
};

function decemberDays() {
  const statuses: CalendarDayStatus[] = [
    "available",
    "partial",
    "booked",
    "closed",
    "out_of_service",
  ];
  const days: CategoryCalendarDay[] = Array.from({ length: 31 }, (_, index) => {
    const status = statuses[index % statuses.length]!;
    return {
      date: `2026-12-${String(index + 1).padStart(2, "0")}`,
      status,
      totalRooms: 5,
      freeRooms: status === "available" ? 5 : status === "partial" ? 2 : 0,
      bookedRooms: status === "booked" ? 5 : 0,
      closedRooms: status === "closed" ? 5 : status === "partial" ? 1 : 0,
      outOfServiceRooms: status === "out_of_service" ? 5 : 0,
    };
  });
  return new Map(days.map((day) => [day.date, day]));
}

describe("availability calendar rebuilt grid", () => {
  it("renders seven inline columns, aligned weekdays and filled status cells in RTL", () => {
    const days = decemberDays();
    const { container } = render(
      <div dir="rtl" style={{ backgroundColor: "#241612", color: "#ffffff", padding: 16 }}>
        <AvailabilityStatusLegend statusLabel={(status) => LABELS[status]} pastLabel="فات" />
        <AvailabilityMonthGrid
          month={new Date(2026, 11, 1)}
          selectedDate="2026-12-20"
          today="2026-12-20"
          dir="rtl"
          locale={ar}
          dayByDate={days}
          categoryDayByDate={days}
          statusLabel={(status) => LABELS[status]}
          freeOfTotal={(day) => `${day.freeRooms}/${day.totalRooms}`}
          dayLabel={(date) => date}
          previousMonthLabel="الشهر اللي فات"
          nextMonthLabel="الشهر اللي جاي"
          onSelectDate={() => {}}
          onMonthChange={() => {}}
        />
      </div>,
    );

    const weekdayRow = screen.getByTestId("availability-weekday-row");
    const dayGrid = screen.getByTestId("availability-day-grid");
    for (const grid of [weekdayRow, dayGrid]) {
      expect(grid.style.display).toBe("grid");
      expect(grid.style.gridTemplateColumns).toBe("repeat(7, minmax(0, 1fr))");
    }
    expect(weekdayRow.children).toHaveLength(7);
    expect([...weekdayRow.children].map((cell) => cell.textContent)).toEqual([
      "سبت",
      "أحد",
      "اثنين",
      "ثلاثاء",
      "أربعاء",
      "خميس",
      "جمعة",
    ]);

    const cells = [...dayGrid.querySelectorAll<HTMLButtonElement>("button[data-date]")];
    expect(cells).toHaveLength(35);
    // 1 Dec 2026 is a Tuesday: Saturday-start grid begins 28 Nov and
    // puts the 1st in the fourth column, under الثلاثاء.
    expect(cells[0]?.dataset["date"]).toBe("2026-11-28");
    expect(cells[3]?.dataset["date"]).toBe("2026-12-01");

    const expectedBackgrounds: Record<string, string> = {
      "2026-12-21": "rgb(187, 247, 208)",
      "2026-12-22": "rgb(254, 215, 170)",
      "2026-12-23": "rgb(254, 202, 202)",
      "2026-12-24": "rgb(212, 212, 216)",
      "2026-12-25": "rgb(39, 39, 42)",
    };
    for (const [date, background] of Object.entries(expectedBackgrounds)) {
      const cell = container.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`);
      expect(cell?.style.backgroundColor).toBe(background);
      expect(cell?.style.minHeight).toBe("54px");
      expect(cell?.style.width).toBe("100%");
    }
    const past = container.querySelector<HTMLButtonElement>('button[data-date="2026-12-01"]');
    expect(past?.disabled).toBe(true);
    expect(past?.dataset["status"]).toBe("past");
    expect(past?.style.backgroundColor).toBe("rgb(228, 228, 231)");
    expect(past?.style.cursor).toBe("not-allowed");
    expect(past?.textContent).not.toContain("5/5");
    expect(container.querySelector('button[data-date="2026-12-21"]')?.textContent).toContain("5/5");
    const partiallyClosed = container.querySelector<HTMLButtonElement>(
      'button[data-date="2026-12-22"]',
    );
    expect(partiallyClosed?.dataset["status"]).toBe("partial");
    expect(partiallyClosed?.dataset["closedRooms"]).toBe("1");
    expect(partiallyClosed?.textContent).toContain("مقفول 1");
    expect(partiallyClosed?.getAttribute("aria-label")).toContain("مقفول 1");

    const expectedDots: Record<CalendarDayStatus, string> = {
      available: "rgb(34, 197, 94)",
      partial: "rgb(249, 115, 22)",
      booked: "rgb(239, 68, 68)",
      closed: "rgb(161, 161, 170)",
      out_of_service: "rgb(82, 82, 91)",
    };
    for (const [status, background] of Object.entries(expectedDots)) {
      const dot = container.querySelector<HTMLElement>(`[data-status-dot="${status}"]`);
      expect(dot?.style.backgroundColor).toBe(background);
      expect(dot?.style.width).toBe("16px");
      expect(dot?.style.height).toBe("16px");
      expect(dot?.style.borderStyle).toBe("solid");
    }
    expect(
      container.querySelector<HTMLElement>('[data-status-dot="past"]')?.style.backgroundColor,
    ).toBe("rgb(113, 113, 122)");
  });

  it("selects a future range by dragging and ignores past days", () => {
    const days = decemberDays();
    const events: string[] = [];
    const { container } = render(
      <AvailabilityMonthGrid
        month={new Date(2026, 11, 1)}
        selectedDate="2026-12-20"
        today="2026-12-20"
        dir="rtl"
        locale={ar}
        dayByDate={days}
        categoryDayByDate={days}
        statusLabel={(status) => LABELS[status]}
        freeOfTotal={(day) => `${day.freeRooms}/${day.totalRooms}`}
        dayLabel={(date) => date}
        previousMonthLabel="الشهر اللي فات"
        nextMonthLabel="الشهر اللي جاي"
        pastLabel="فات"
        rangeStart="2026-12-21"
        rangeEnd="2026-12-23"
        selectable
        onRangeStart={(date) => events.push(`start:${date}`)}
        onRangeExtend={(date) => events.push(`extend:${date}`)}
        onRangeEnd={() => events.push("end")}
        onSelectDate={() => {}}
        onMonthChange={() => {}}
      />,
    );
    const past = container.querySelector<HTMLButtonElement>('button[data-date="2026-12-19"]')!;
    fireEvent.pointerDown(past, { button: 0 });
    const first = container.querySelector<HTMLButtonElement>('button[data-date="2026-12-21"]')!;
    const last = container.querySelector<HTMLButtonElement>('button[data-date="2026-12-23"]')!;
    fireEvent.pointerDown(first, { button: 0 });
    fireEvent.pointerEnter(last);
    fireEvent.pointerUp(last);
    expect(events).toEqual(["start:2026-12-21", "extend:2026-12-23", "end"]);
    expect(first.dataset["inRange"]).toBe("true");
    expect(last.dataset["inRange"]).toBe("true");
  });
});

import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FormError } from "@/components/FormError";

afterEach(cleanup);

describe("instinct forms and accessibility batch", () => {
  it("#27 renders translated form errors as one announced alert tied by id", () => {
    render(
      <>
        <input aria-invalid aria-describedby="field-error" />
        <FormError id="field-error" message="راجع الحقل ده" />
        <FormError id="empty-error" message={undefined} />
      </>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.id).toBe("field-error");
    expect(alert.textContent).toBe("راجع الحقل ده");
    expect(document.getElementById("empty-error")).toBeNull();

    const checkout = readFileSync("src/routes/book.checkout.tsx", "utf8");
    expect(checkout).toContain("<FormError");
    expect(checkout).not.toContain('className="mt-1 text-sm text-destructive"');
    const adminUi = readFileSync("src/components/admin/AdminUI.tsx", "utf8");
    expect(adminUi).toContain("return <FormError id={id} message={message} />;");
    const exchange = readFileSync("src/components/admin/ExchangeRateConverter.tsx", "utf8");
    expect(exchange).toContain('aria-describedby={!valid ? id + "-amount-error" : undefined}');
    expect(exchange).toContain('message={ec("invalid")}');
  });

  it("#26 anchors the date calendar to its trigger and selected month", () => {
    const picker = readFileSync("src/components/booking/StayDatePicker.tsx", "utf8");
    expect(picker).toContain('side="bottom"');
    expect(picker).toContain("avoidCollisions");
    expect(picker).not.toContain('sticky="always"');
    const calendar = readFileSync("src/components/booking/RoomAvailabilityCalendar.tsx", "utf8");
    expect(calendar).toContain("const [month, setMonth]");
    expect(calendar).toContain("if (checkIn) setMonth(parseISO(checkIn));");
    expect(calendar).toContain("onMonthChange: setMonth");
    expect(calendar).not.toContain("defaultMonth: range.from");
  });

  it("#32 keeps guest and journey steppers readable in dark mode", () => {
    const book = readFileSync("src/routes/book.index.tsx", "utf8");
    expect(book.match(/dark:border-foreground\/45/g)).toHaveLength(2);
    expect(book).toContain("disabled:opacity-70");
    expect(book).toContain("aria-label={`${label}: ${value}`}");
    const journey = readFileSync("src/components/booking/BookingJourney.tsx", "utf8");
    expect(journey).toContain("dark:border-foreground/75");
    expect(journey).toContain("dark:bg-foreground/75");
  });

  it("#48 names the notification bell with a localized live unread count", () => {
    const bell = readFileSync("src/components/admin/AdminNotifications.tsx", "utf8");
    expect(bell).toContain('role="status" aria-live="polite"');
    expect(bell).toContain(
      'aria-label={`${copy("title")}: ${formatNumber(lang, unread)} ${copy("unread")}`}',
    );
    expect(bell).toContain('aria-haspopup="dialog"');
    expect(bell).toContain('<BellRing aria-hidden="true" />');
    expect(bell).toContain('aria-hidden="true"\n            className="absolute -end-1');
  });
});

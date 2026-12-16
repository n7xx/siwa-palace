import { afterEach, describe, expect, it, vi } from "vitest";
import { categoryAvailability, isSellableRoom, nightlyRateFor, quote } from "@/lib/booking/engine";
import { mapReservationError } from "@/lib/booking/reservation-rules";
import { renderEmail } from "@/lib/backend/email-templates";
import { seedBookingData } from "./fixtures/booking-fixture";

const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

function setup() {
  const d = seedBookingData();
  const category = d.categories.find((c) => c.id === "cat-sample-double")!;
  const ratePlan = d.ratePlans.find((p) => p.categoryId === category.id)!;
  return { d, category, ratePlan };
}

describe("room operational status", () => {
  it("only active, in-service rooms are sellable", () => {
    expect(isSellableRoom({ active: true, status: "in_service" })).toBe(true);
    expect(isSellableRoom({ active: true, status: "maintenance" })).toBe(false);
    expect(isSellableRoom({ active: true, status: "out_of_service" })).toBe(false);
    expect(isSellableRoom({ active: false, status: "in_service" })).toBe(false);
  });
  it("a room under maintenance reduces availability by one", () => {
    const { d, category } = setup();
    const before = categoryAvailability(d, category.id, future(20), future(22));
    const first = d.rooms.find((r) => r.categoryId === category.id)!;
    const after = categoryAvailability(
      {
        ...d,
        rooms: d.rooms.map((r) =>
          r.id === first.id ? { ...r, status: "maintenance" as const } : r,
        ),
      },
      category.id,
      future(20),
      future(22),
    );
    expect(after).toBe(before - 1);
  });
});

describe("seasonal prices and stay limits", () => {
  it("uses the seasonal price inside the season and the base price outside (end date exclusive)", () => {
    const { ratePlan } = setup();
    const plan = {
      ...ratePlan,
      nightlyRateMinor: 100_000,
      seasonalRates: [{ start: "2030-12-20", end: "2031-01-05", nightlyRateMinor: 150_000 }],
    };
    expect(nightlyRateFor(plan, "2030-12-19")).toBe(100_000);
    expect(nightlyRateFor(plan, "2030-12-20")).toBe(150_000);
    expect(nightlyRateFor(plan, "2031-01-04")).toBe(150_000);
    expect(nightlyRateFor(plan, "2031-01-05")).toBe(100_000);
  });
  it("a stay crossing into a season is priced night by night", () => {
    const { category, ratePlan } = setup();
    const start = future(30);
    const seasonStart = future(31);
    const plan = {
      ...ratePlan,
      nightlyRateMinor: 100_000,
      seasonalRates: [{ start: seasonStart, end: future(40), nightlyRateMinor: 150_000 }],
    };
    const q = quote({
      category,
      ratePlan: plan,
      checkIn: start,
      checkOut: future(32),
      rooms: 1,
      adults: 1,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    });
    expect(q.ok && q.price.subtotalMinor).toBe(250_000);
  });
  it("rejects stays shorter than the minimum or longer than the maximum nights", () => {
    const { category, ratePlan } = setup();
    const plan = { ...ratePlan, minNights: 2, maxNights: 5 };
    const base = {
      category,
      ratePlan: plan,
      rooms: 1,
      adults: 1,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    };
    expect(quote({ ...base, checkIn: future(10), checkOut: future(11) })).toEqual({
      ok: false,
      error: "stay_length",
    });
    expect(quote({ ...base, checkIn: future(10), checkOut: future(16) })).toEqual({
      ok: false,
      error: "stay_length",
    });
    expect(quote({ ...base, checkIn: future(10), checkOut: future(12) }).ok).toBe(true);
  });
  it("maps database errors for stay limits and taken rooms", () => {
    expect(mapReservationError("stay_length")).toBe("stay_length");
    expect(mapReservationError("room_unavailable")).toBe("room_unavailable");
    expect(
      mapReservationError(
        'conflicting key value violates exclusion constraint "reservations_no_double_room"',
      ),
    ).toBe("room_unavailable");
  });
});

describe("CAPTCHA fails closed", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it("refuses submissions when Turnstile keys are missing", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("TURNSTILE_SITE_KEY", "");
    const { verifyCaptcha } = await import("@/lib/backend/captcha.server");
    expect(await verifyCaptcha("any-token", "1.2.3.4")).toBe("not_configured");
  });
});

describe("guest emails", () => {
  const hotel = { email: "", phone: "", address: "", siteUrl: "https://example.test" };
  it("include reference, dates, status and a manage link, and escape guest input", () => {
    const mail = renderEmail(
      "confirmed",
      {
        reference: "SP-ABC234",
        guest_name: "<b>Sara</b>",
        check_in: "2030-03-01",
        check_out: "2030-03-04",
        adults: 2,
        children: 0,
        rooms: 1,
        total_minor: 540000,
        currency: "EGP",
      },
      hotel,
    );
    expect(mail.subject).toContain("SP-ABC234");
    expect(mail.html).toContain("https://example.test/manage?ref=SP-ABC234");
    expect(mail.html).not.toContain("<b>Sara</b>");
    expect(mail.text).toContain("1 March 2030");
  });
  it("date-change emails show the previous dates", () => {
    const mail = renderEmail(
      "dates_changed",
      {
        reference: "SP-X",
        check_in: "2030-03-05",
        check_out: "2030-03-07",
        old_check_in: "2030-03-01",
        old_check_out: "2030-03-03",
      },
      hotel,
    );
    expect(mail.text).toContain("1 March 2030 → 3 March 2030");
  });
});

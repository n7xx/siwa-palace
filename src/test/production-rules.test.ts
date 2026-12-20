import { describe, expect, it } from "vitest";
import {
  reservationRequestSchema,
  lookupSchema,
  mapReservationError,
  RATE_LIMITS,
} from "@/lib/booking/reservation-rules";
import { guestView } from "@/lib/booking/guest-view";
import { bookingDiff } from "@/lib/api/admin-data";
import { backendErrorKey } from "@/lib/site-defaults";
import { mediaFileProblem } from "@/lib/backend/media";
import { inviteSchema } from "@/lib/staff-rules";
import { seedBookingData } from "./fixtures/booking-fixture";
import { enrichBookingDemo } from "./fixtures/booking-demo-fixture";
import { paymentStatusKey } from "@/lib/booking/payment-labels";

const valid = {
  clientRequestId: "6f1c6c2e-7a50-4b5e-9a3c-2f0f9d1d4e11",
  categoryId: "c",
  ratePlanId: "r",
  checkIn: "2030-01-01",
  checkOut: "2030-01-03",
  adults: 2,
  children: 0,
  rooms: 1,
  guest: {
    name: "Ann",
    email: "ANN@Example.com ",
    phone: "+20 1001234567",
    country: "EG",
    arrivalTime: "14:30",
    requests: "",
  },
};

describe("Public booking request validation", () => {
  it("normalizes the guest email", () => {
    expect(reservationRequestSchema.parse(valid).guest.email).toBe("ann@example.com");
  });
  it("normalizes international and local guest phones to E.164", () => {
    expect(
      reservationRequestSchema.parse({
        ...valid,
        guest: { ...valid.guest, phone: "+201207861308" },
      }).guest.phone,
    ).toBe("+201207861308");
    expect(
      reservationRequestSchema.parse({
        ...valid,
        guest: { ...valid.guest, phone: "01207861308" },
      }).guest.phone,
    ).toBe("+201207861308");
  });
  it("rejects an empty name", () => {
    expect(
      reservationRequestSchema.safeParse({ ...valid, guest: { ...valid.guest, name: " " } })
        .success,
    ).toBe(false);
  });
  it("rejects an invalid email", () => {
    expect(
      reservationRequestSchema.safeParse({ ...valid, guest: { ...valid.guest, email: "nope" } })
        .success,
    ).toBe(false);
  });
  it("rejects letters in the phone number", () => {
    expect(
      reservationRequestSchema.safeParse({ ...valid, guest: { ...valid.guest, phone: "call me" } })
        .success,
    ).toBe(false);
  });
  it("rejects a short phone fragment", () => {
    expect(
      reservationRequestSchema.safeParse({ ...valid, guest: { ...valid.guest, phone: "+20 123" } })
        .success,
    ).toBe(false);
  });
  it("rejects a filled honeypot field", () => {
    expect(reservationRequestSchema.safeParse({ ...valid, website: "spam.example" }).success).toBe(
      false,
    );
  });
  it("rejects more than 10 rooms", () => {
    expect(reservationRequestSchema.safeParse({ ...valid, rooms: 11 }).success).toBe(false);
  });
  it("requires an idempotency id", () => {
    expect(reservationRequestSchema.safeParse({ ...valid, clientRequestId: "x" }).success).toBe(
      false,
    );
  });
  it("accepts only SP- references for lookups", () => {
    expect(lookupSchema.parse({ reference: " sp-abc234 ", email: "a@b.co" }).reference).toBe(
      "SP-ABC234",
    );
    expect(lookupSchema.safeParse({ reference: "DROP TABLE", email: "a@b.co" }).success).toBe(
      false,
    );
  });
  it("limits each visitor to 5 booking requests per 10 minutes and 3 per email per hour", () => {
    expect(RATE_LIMITS.createPerIp).toEqual({ limit: 5, windowSeconds: 600 });
    expect(RATE_LIMITS.createPerEmail).toEqual({ limit: 3, windowSeconds: 3600 });
  });
  it("maps database refusals to guest messages", () => {
    expect(mapReservationError("sold_out")).toBe("sold_out");
    expect(mapReservationError("rate_unavailable")).toBe("unavailable");
    expect(mapReservationError("boom")).toBe("server");
  });
});

describe("Guest-safe booking view", () => {
  const data = enrichBookingDemo(seedBookingData());
  const res = {
    ...data.reservations[0]!,
    notes: "VIP — internal",
    assignedTo: "staff-1",
    status: "confirmed" as const,
    checkIn: "2999-01-01",
    checkOut: "2999-01-03",
    ratePlanSnapshot: {
      ...data.reservations[0]!.ratePlanSnapshot,
      cancellation: "flexible" as const,
    },
  };
  const pays = [
    {
      id: "p",
      reservationId: res.id,
      kind: "payment" as const,
      amountMinor: 100,
      currency: "USD" as const,
      status: "succeeded" as const,
      createdAt: "",
      method: "cash" as const,
      note: "cash in drawer 2",
      recordedBy: "admin-1",
    },
  ];
  const view = guestView(res, pays, null, "2030-01-01");
  it("never exposes internal notes or staff identities", () => {
    expect(view.reservation.notes).toBe("");
    expect(view.reservation.assignedTo).toBeNull();
    expect(view.payments[0]?.note).toBe("");
    expect(view.payments[0]?.recordedBy).toBeNull();
  });
  it("allows asking management to change a live booking, whatever its terms", () => {
    expect(view.changeRequestable).toBe(true);
    // Check-in day and non-refundable terms may still ask; management decides.
    expect(
      guestView({ ...res, checkIn: "2030-01-01", checkOut: "2030-01-03" }, pays, null, "2030-01-01")
        .changeRequestable,
    ).toBe(true);
    expect(
      guestView(
        { ...res, ratePlanSnapshot: { ...res.ratePlanSnapshot, cancellation: "non_refundable" } },
        pays,
        null,
        "2030-01-01",
      ).changeRequestable,
    ).toBe(true);
    // Finished or cancelled bookings cannot ask, and phone proof never can.
    expect(
      guestView({ ...res, checkOut: "2030-01-01" }, pays, null, "2030-01-01").changeRequestable,
    ).toBe(false);
    expect(guestView(res, pays, null, "2030-01-01", false).changeRequestable).toBe(false);
  });
});

describe("Dashboard persistence diff", () => {
  it("finds added, changed and removed rows by id", () => {
    const d = bookingDiff(
      [
        { id: "a", v: 1 },
        { id: "b", v: 1 },
      ],
      [
        { id: "a", v: 2 },
        { id: "c", v: 1 },
      ],
    );
    expect(d.added.map((x) => x.id)).toEqual(["c"]);
    expect(d.changed.map((x) => x.id)).toEqual(["a"]);
    expect(d.removed.map((x) => x.id)).toEqual(["b"]);
  });
  it("recognizes double-booking and last-admin refusals", () => {
    expect(
      backendErrorKey(
        new Error(
          'conflicting key value violates exclusion constraint "reservations_no_double_room"',
        ),
      ),
    ).toBe("reservations_no_double_room");
    expect(backendErrorKey(new Error("last_admin"))).toBe("last_admin");
  });
});

describe("Uploads, invitations and payment labels", () => {
  it("accepts photos up to 10 MB only", () => {
    expect(mediaFileProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
    expect(mediaFileProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).toBe("size");
    expect(mediaFileProblem({ type: "application/pdf", size: 10 })).toBe("type");
  });
  it("invites only admin, staff or viewer roles with a normalized email", () => {
    expect(inviteSchema.parse({ email: " Owner@Hotel.EG ", role: "admin" }).email).toBe(
      "owner@hotel.eg",
    );
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "superuser" }).success).toBe(false);
  });
  it("labels failed payments distinctly from save failures", () => {
    expect(paymentStatusKey("failed")).toBe("paymentFailed");
  });
});

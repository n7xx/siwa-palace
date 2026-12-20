import { describe, expect, it } from "vitest";
import { journeyStep, minPasswordLength, profileSchema, safeReturnPath } from "@/lib/auth-rules";
import { guestData as arGuest } from "@/lib/tuple-copy/ar";
import { guestData as deGuest } from "@/lib/tuple-copy/de";
import { guestData as enGuest } from "@/lib/tuple-copy/en-guest";
import { guestData as esGuest } from "@/lib/tuple-copy/es";
import { guestData as frGuest } from "@/lib/tuple-copy/fr";
import { guestData as itGuest } from "@/lib/tuple-copy/it";
import { guestData as ruGuest } from "@/lib/tuple-copy/ru";

describe("guest account return destinations", () => {
  it("preserves a selected stay through login", () => {
    const next =
      "/book/checkout?categoryId=double&checkIn=2026-11-02&checkOut=2026-11-05&adults=2&rooms=1";
    expect(safeReturnPath(next)).toBe(next);
  });
  it("rejects external destinations and login loops", () => {
    for (const next of [
      "https://example.com",
      "//example.com",
      "/\\example.com",
      "/auth",
      "/auth/callback",
      "/reset-password",
    ])
      expect(safeReturnPath(next)).toBe("/account");
  });
});
describe("four-step booking journey", () => {
  it("first is choosing dates and room", () => {
    expect(journeyStep("/book")).toBe(1);
    expect(journeyStep("/book/room/double")).toBe(1);
  });
  it("second is guest details", () => {
    expect(journeyStep("/book/checkout")).toBe(2);
  });
  it("third is payment", () => {
    expect(journeyStep("/book/payment/SP-TEST")).toBe(3);
  });
  it("fourth is confirmation", () => {
    expect(journeyStep("/book/confirmation/SP-TEST")).toBe(4);
  });
  it("bare and trailing-slash stage paths keep their step", () => {
    expect(journeyStep("/book/")).toBe(1);
    expect(journeyStep("/book/checkout/")).toBe(2);
    expect(journeyStep("/book/payment")).toBe(3);
    expect(journeyStep("/book/payment/")).toBe(3);
    expect(journeyStep("/book/confirmation")).toBe(4);
    expect(journeyStep("/book/confirmation/")).toBe(4);
  });
});
describe("private profile updates", () => {
  it("never accepts a different owner or a role in editable profile data", () => {
    expect(
      profileSchema.parse({
        full_name: "Guest",
        phone: "",
        country: "",
        id: "another-user",
        role: "admin",
      }),
    ).toEqual({ full_name: "Guest", phone: "", country: "" });
  });
});

describe("password minimum hint", () => {
  it("matches the independent backend minimum of 12 and legacy 8", () => {
    expect(minPasswordLength(true)).toBe(12);
    expect(minPasswordLength(false)).toBe(8);
  });
  it("states 12 in every guest-copy language", () => {
    const hints = [enGuest, arGuest, frGuest, deGuest, itGuest, esGuest, ruGuest].map(
      (data) => data.passwordHint12,
    );
    expect(hints).toHaveLength(7);
    for (const hint of hints) expect(hint).toMatch(/12|١٢/);
  });
});

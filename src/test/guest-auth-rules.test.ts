import { describe, expect, it } from "vitest";
import { journeyStep, minPasswordLength, profileSchema, safeReturnPath } from "@/lib/auth-rules";
import { guestCopy } from "@/lib/guest-copy";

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
    expect(guestCopy.passwordHint12).toHaveLength(7);
    for (const hint of guestCopy.passwordHint12) expect(hint).toMatch(/12|١٢/);
  });
});

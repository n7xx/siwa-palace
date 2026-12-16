import { describe, expect, it } from "vitest";
import { journeyStep, profileSchema, safeReturnPath } from "@/lib/auth-rules";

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

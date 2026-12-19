import { describe, expect, it } from "vitest";
import { explicitReturnPath, postSignInPath } from "@/lib/auth-rules";

describe("post sign-in destination", () => {
  it("respects an explicit next for staff instead of diverting to the dashboard", () => {
    // Instinct item 4: an admin sent to sign in from checkout returns to
    // that exact checkout; any other explicit safe next wins too.
    const checkout =
      "/book/checkout?categoryId=double&ratePlanId=flex&checkIn=2026-11-02&checkOut=2026-11-05&adults=2&children=0&rooms=1";
    expect(postSignInPath(checkout, true)).toBe(checkout);
    expect(postSignInPath("/account", true)).toBe("/account");
    expect(postSignInPath("/", true)).toBe("/");
    expect(postSignInPath("/admin/reservations", true)).toBe("/admin/reservations");
  });
  it("respects an explicit checkout destination for admins and staff", () => {
    const checkout = "/book/checkout?categoryId=double&checkIn=2027-01-10";
    expect(postSignInPath(checkout, true)).toBe(checkout);
    expect(postSignInPath("/book?checkIn=2027-01-10", true)).toBe("/book?checkIn=2027-01-10");
  });
  it("applies role defaults only when no next was requested", () => {
    expect(postSignInPath(undefined, true)).toBe("/admin");
    expect(postSignInPath(null, true)).toBe("/admin");
    expect(postSignInPath(undefined, false)).toBe("/account");
  });
  it("never honors an unsafe or looping next", () => {
    for (const next of ["https://example.com", "//example.com", "/auth", "/auth/callback"]) {
      expect(explicitReturnPath(next)).toBeUndefined();
      expect(postSignInPath(next, true)).toBe("/admin");
      expect(postSignInPath(next, false)).toBe("/account");
    }
  });
  it("returns guests to where they were", () => {
    expect(postSignInPath("/book/checkout?x=1", false)).toBe("/book/checkout?x=1");
  });
});

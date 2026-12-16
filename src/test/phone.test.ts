import { describe, expect, it } from "vitest";
import { dialCode, joinPhone, splitPhone } from "@/lib/phone";

describe("phone dial codes", () => {
  it("maps country to dial code", () => {
    expect(dialCode("EG")).toBe("+20");
    expect(dialCode("SA")).toBe("+966");
  });
  it("joins dropping national leading zero", () =>
    expect(joinPhone("EG", "01207861308")).toBe("+20 1207861308"));
  it("splits stored number back", () =>
    expect(splitPhone("+20 1207861308", "", ["EG", "US"])).toEqual({
      country: "EG",
      local: "1207861308",
    }));
  it("keeps hint for shared +1", () =>
    expect(splitPhone("+1 5551234", "CA", ["US", "CA"]).country).toBe("CA"));
});

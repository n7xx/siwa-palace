import { describe, expect, it } from "vitest";
import { dialCode, isValidPhone, joinPhone, normalizePhone, splitPhone } from "@/lib/phone";

describe("phone dial codes", () => {
  it("maps country to dial code", () => {
    expect(dialCode("EG")).toBe("+20");
    expect(dialCode("SA")).toBe("+966");
  });
  it("joins a local number to E.164 dropping the national leading zero", () =>
    expect(joinPhone("EG", "01207861308")).toBe("+201207861308"));
  it("never doubles the calling code for a pasted international number", () => {
    expect(joinPhone("EG", "+201207861308")).toBe("+201207861308");
    expect(joinPhone("EG", "+20 120 786 1308")).toBe("+201207861308");
    expect(joinPhone("EG", "00201207861308")).toBe("+201207861308");
    expect(joinPhone("EG", "201207861308")).toBe("+201207861308");
  });
  it("keeps a foreign international number in its own country", () =>
    expect(joinPhone("EG", "+442071234567")).toBe("+442071234567"));
  it("splits stored E.164 and legacy spaced numbers back", () => {
    expect(splitPhone("+201207861308", "US", ["EG", "US"])).toEqual({
      country: "EG",
      local: "1207861308",
    });
    expect(splitPhone("+20 1207861308", "", ["EG", "US"])).toEqual({
      country: "EG",
      local: "1207861308",
    });
    expect(splitPhone("00201207861308", "US", ["EG", "US"])).toEqual({
      country: "EG",
      local: "1207861308",
    });
  });
  it("keeps hint for shared +1", () =>
    expect(splitPhone("+1 5551234", "CA", ["US", "CA"]).country).toBe("CA"));
});

describe("phone E.164 normalization", () => {
  it("normalizes international, 00, bare-code, and local forms alike", () => {
    expect(normalizePhone("+201207861308")).toBe("+201207861308");
    expect(normalizePhone("+20 (120) 786-1308")).toBe("+201207861308");
    expect(normalizePhone("00201207861308")).toBe("+201207861308");
    expect(normalizePhone("201207861308", "EG")).toBe("+201207861308");
    expect(normalizePhone("01207861308", "EG")).toBe("+201207861308");
    expect(normalizePhone("1207861308", "EG")).toBe("+201207861308");
    expect(normalizePhone("07123456789", "GB")).toBe("+447123456789");
    expect(normalizePhone("442071234567", "EG")).toBe("+442071234567");
    expect(normalizePhone("")).toBe("");
  });
  it("returns null for fragments and malformed input", () => {
    expect(normalizePhone("123", "EG")).toBeNull();
    expect(normalizePhone("+20 123")).toBeNull();
    expect(normalizePhone("call me")).toBeNull();
    expect(normalizePhone("+20+1207861308")).toBeNull();
  });
});

describe("checkout phone validation", () => {
  it("rejects short fragments even with a dial code", () => {
    expect(isValidPhone("123")).toBe(false);
    expect(isValidPhone("+20 123")).toBe(false);
    expect(isValidPhone("call me")).toBe(false);
  });
  it("accepts optional empty and real international/local numbers", () => {
    expect(isValidPhone("")).toBe(true);
    expect(isValidPhone("+201207861308")).toBe(true);
    expect(isValidPhone("+20 1207861308")).toBe(true);
    expect(isValidPhone("00201207861308")).toBe(true);
    expect(isValidPhone("+1 202 555 0123")).toBe(true);
    expect(isValidPhone("01012345678")).toBe(true);
    expect(isValidPhone("01207861308", "EG")).toBe(true);
  });
});

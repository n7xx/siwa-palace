import { describe, expect, it } from "vitest";
import { roomPreferenceCategory } from "@/lib/room-reference-media";

describe("Room preference links", () => {
  it("recognizes only explicit preference IDs without creating inventory", () => {
    expect(roomPreferenceCategory("preference-single")).toBe("single");
    expect(roomPreferenceCategory("preference-double")).toBe("double");
    expect(roomPreferenceCategory("preference-triple")).toBe("triple");
    expect(roomPreferenceCategory("arbitrary-room")).toBeUndefined();
  });
});

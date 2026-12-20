import { describe, expect, it } from "vitest";
import { flagUrl, loadFlagUrl } from "@/lib/flag-assets";

describe("flag assets", () => {
  it("ships hand-written language flags in the always-on bundle", () => {
    for (const code of ["eg", "us", "fr", "de", "it", "es", "ru"]) {
      expect(flagUrl(code)).toBeTruthy();
    }
  });

  it("keeps extra-language flags out of the always-on bundle", async () => {
    expect(flagUrl("gb")).toBeUndefined();
    await expect(loadFlagUrl("gb")).resolves.toBeTruthy();
    await expect(loadFlagUrl("us")).resolves.toBe(flagUrl("us"));
    await expect(loadFlagUrl("zz")).resolves.toBeUndefined();
  });
});

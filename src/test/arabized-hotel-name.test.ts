import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOTEL_FACTS } from "@/lib/seo-facts";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe("arabized hotel name", () => {
  it("shows سيوه بالاس in Arabic UI, not the translated name", () => {
    const files = [...walk("src"), ...walk("backend/src")].filter(
      (f) => /\.(ts|tsx)$/.test(f) && !f.includes("src/test/") && !f.endsWith("seo-facts.ts"),
    );
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toContain("قصر سيوة");
    }
    const publicCopy = readFileSync("src/lib/tuple-copy/ar-public.ts", "utf8");
    expect(publicCopy).toContain('"Siwa Palace": "سيوه بالاس"');
  });

  it("keeps entity matching for search", () => {
    expect(HOTEL_FACTS.name).toBe("Siwa Palace");
    expect(HOTEL_FACTS.alternateNames).toContain("Siwa Palace Eco-Lodge");
    expect(HOTEL_FACTS.alternateNames).toContain("سيوه بالاس");
    expect(HOTEL_FACTS.alternateNames).toContain("سيوة بالاس");
    expect(HOTEL_FACTS.alternateNames).toContain("قصر سيوة");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
describe("public premium and unpriced rooms", () => {
  it("shows available unpriced categories instead of misleading no-match", () => {
    const s = read("src/routes/book.index.tsx");
    expect(s).toContain("unpricedCategories");
    expect(s).toContain("bk.results.pricesNotPublished");
    expect(s).toContain("categoryAvailability");
  });
  it("uses warm premium surfaces and minimal room-card icons", () => {
    expect(read("src/styles.css")).toContain("--section-warm");
    expect(read("src/components/RoomCard.tsx")).not.toContain("BedDouble");
    expect(read("src/components/RoomCard.tsx")).not.toContain("Users");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("UI audit 2026-12-28 regressions", () => {
  it("C1 calendar months stack until the container fits two", () => {
    const cal = read("src/components/booking/RoomAvailabilityCalendar.tsx");
    expect(cal).toContain("@container");
    expect(cal).toContain("@min-[620px]:grid-cols-2");
    expect(read("src/components/ui/calendar.tsx")).not.toContain("min-w-(--cell-size)");
  });

  it("C2 Arabic copy is bundled for first paint", () => {
    expect(read("src/lib/i18n.tsx")).toContain('from "./i18n-dicts/ar"');
    expect(read("src/lib/tuple-copy.ts")).toContain("ar-public");
    expect(read("src/lib/booking/copy-loader.ts")).toContain('from "./copy-dicts/ar"');
  });

  it("C3 navigation shows a pending skeleton instead of stale content", () => {
    const router = read("src/router.tsx");
    expect(router).toContain("defaultPendingComponent");
    expect(router).toContain('defaultPreload: "intent"');
  });

  it("C5 support chat is icon only and not duplicated on contact", () => {
    expect(read("src/components/SupportChatEntry.tsx")).toContain('pathname === "/contact"');
    expect(read("src/components/SupportChatWidget.tsx")).not.toContain("sm:w-auto");
  });

  it("M1 section spacing is capped", () => {
    const css = read("src/styles.css");
    expect(css).toContain("clamp(2.5rem, 5vw, 4rem)");
    expect(css).not.toContain("clamp(4.5rem, 9vw, 8.5rem)");
  });

  it("M3 room price headline includes tax", () => {
    const price = read("src/components/RoomPriceSummary.tsx");
    expect(price).toContain("taxPercent");
    expect(price).toContain("شامل ضريبة");
  });

  it("M7 theme is applied before first paint", () => {
    expect(read("src/routes/__root.tsx")).toContain("siwapalace.theme");
  });

  it("M9 gallery shows all active categories without repeated captions", () => {
    const gallery = read("src/routes/gallery.tsx");
    expect(gallery).not.toContain("category.slug === MEDIA_SLOTS.homeImpressions");
    expect(gallery).toContain("{it.caption && (");
  });

  it("M11 triple room exclusion is explained and room links initialise search", () => {
    const book = read("src/routes/book.index.tsx");
    expect(book).toContain("occupancyExcluded");
    expect(book).toContain("s.roomId");
    expect(book).not.toContain("min-h-[57rem]");
  });
});

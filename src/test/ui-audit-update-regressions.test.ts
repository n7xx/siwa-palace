import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("UI audit update 2026-12-28 regressions", () => {
  it("room calendar is full width below the grid with capped months", () => {
    const room = read("src/routes/rooms.$roomId.tsx");
    expect(room).toContain("mx-auto mt-12 max-w-3xl");
    expect(room).toContain("lg:sticky lg:top-32 lg:col-span-7");
    const cal = read("src/components/booking/RoomAvailabilityCalendar.tsx");
    expect(cal).toContain("max-w-[648px]");
    expect(cal).toContain("max-w-[19.25rem]");
  });

  it("percent sign follows locale order, never forced ltr", () => {
    expect(read("src/lib/locales.ts")).toContain("export function formatPercent");
    for (const path of [
      "src/components/DiscountBadge.tsx",
      "src/components/RoomPriceSummary.tsx",
      "src/components/booking/PriceSummary.tsx",
      "src/routes/book.checkout.tsx",
      "src/routes/book.room.$categoryId.tsx",
    ]) {
      const src = read(path);
      expect(src).toContain("formatPercent");
      expect(src).not.toContain('dir="ltr">{');
      expect(src).not.toContain("\\u2066");
    }
  });

  it("gallery merges small categories and dedupes alt text", () => {
    const gallery = read("src/routes/gallery.tsx");
    expect(gallery).toContain("more-photos");
    expect(gallery).toContain("صور إضافية من سيوة بالاس");
    expect(gallery).toContain("صورة ${index + 1} من");
  });

  it("booking cards rebalance columns and price never breaks", () => {
    const book = read("src/routes/book.index.tsx");
    expect(book).toContain("lg:grid-cols-[300px_minmax(0,1fr)]");
    expect(book).toContain("lg:grid-cols-[minmax(0,1fr)_260px]");
    expect(read("src/components/booking/PriceSummary.tsx")).toContain(
      "whitespace-nowrap tabular-nums",
    );
  });

  it("date popover is fixed width, clears the header, big cells", () => {
    const picker = read("src/components/booking/StayDatePicker.tsx");
    expect(picker).toContain("w-[min(22.5rem,calc(100vw-1.5rem))]");
    expect(picker).toContain("--site-header-height");
    expect(picker).toContain("formatWeekdayName");
    expect(picker).toContain("[--cell-size:2.75rem]");
  });

  it("chat button clears the all photos link and footer row", () => {
    expect(read("src/routes/index.tsx")).toContain("me-12 h-auto");
    expect(read("src/components/SiteChrome.tsx")).toContain("pe-20");
    const css = read("src/styles.css");
    expect(css).toContain("@media (min-width: 768px)");
  });

  it("three room cards share one row on large screens", () => {
    expect(read("src/routes/rooms.index.tsx")).toContain("rooms-three-grid");
    expect(read("src/routes/index.tsx")).toContain("rooms-three-grid");
    expect(read("src/styles.css")).toContain(".rooms-three-grid .room-card h3");
  });

  it("sticky chrome is compact after scroll", () => {
    const css = read("src/styles.css");
    expect(css).not.toContain(".header-main {\n  min-height: 88px;");
    expect(css).toContain(".property-section-nav .property-section-link");
    expect(read("src/components/BookingProperty.tsx")).toContain("property-section-link h-11");
  });
});

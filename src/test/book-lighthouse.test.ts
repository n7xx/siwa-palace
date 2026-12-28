import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const book = readFileSync("src/routes/book.index.tsx", "utf8");
const priceDisplay = readFileSync("src/lib/use-price-display.ts", "utf8");
const exchange = readFileSync("src/lib/use-exchange-rates.ts", "utf8");

describe("/book Lighthouse guards", () => {
  it("opens searched so the results heading is not client-delayed LCP", () => {
    expect(book).toContain("const [searched, setSearched] = useState(true)");
    expect(book).toContain("s.checkIn ?? todayISO()");
  });
  it("reserves results space and skeletons while loading to avoid CLS", () => {
    expect(book).not.toContain("min-h-[57rem]");
    expect(book).toContain("animate-pulse");
  });
  it("lazy-loads the availability calendar only when opened", () => {
    expect(book).toContain("LazyRoomAvailabilityCalendar");
    expect(book).not.toContain(
      'import { RoomAvailabilityCalendar } from "@/components/booking/RoomAvailabilityCalendar"',
    );
  });
  it("does not fetch exchange rates for public USD prices", () => {
    expect(priceDisplay).not.toContain("useExchangeRates");
    expect(priceDisplay).toContain("OPERATIONAL_CURRENCY");
    expect(priceDisplay).toContain('lang === "ar" ? "دولار أمريكي"');
    expect(exchange).toContain("enabled: hydrated && enabled");
  });
});

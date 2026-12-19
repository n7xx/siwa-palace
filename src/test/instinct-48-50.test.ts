import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { bookingCount } from "@/lib/booking/copy";
import { loadBookingCopy } from "@/lib/booking/copy-loader";
import { ownerLabel } from "@/lib/interface-copy";
import { loadTupleCopy } from "@/lib/tuple-copy";

describe("Instinct 48-50 strict", () => {
  beforeAll(async () => {
    await loadBookingCopy("ar");
    await loadTupleCopy("ar");
  });

  it("#48 one CTA link per booking result card, photo is not a second link", () => {
    const book = readFileSync("src/routes/book.index.tsx", "utf8");
    const card = book.slice(book.indexOf("booking-result-card"));
    expect(card.match(/to="\/book\/room\/\$categoryId"/g)).toHaveLength(1);
    expect(card).not.toContain("RoomPhotoLink");
    expect(card).toContain('bc("bk.results.viewRoom")');
  });

  it("#49 bed shorthand, counts and combinations localize in Arabic", () => {
    expect(ownerLabel("ar", "1 queen")).toBe("سرير كوين واحد");
    expect(ownerLabel("ar", "queen")).toBe("سرير كوين");
    expect(ownerLabel("ar", "2 queen beds")).toBe("2 أسرّة كوين");
    expect(ownerLabel("ar", "1 queen bed + 1 single bed")).toBe("سرير كوين واحد + سرير فردي واحد");
    expect(ownerLabel("ar", "King bed and sofa bed")).toBe("سرير كينج + أريكة سرير");
    expect(ownerLabel("ar", "Custom owner words")).toBe("Custom owner words");
    // Honeypot fields stay hidden, never a visible English label.
    for (const file of ["src/components/ContactForm.tsx", "src/routes/book.checkout.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain('aria-hidden="true" hidden');
    }
  });

  it("#50 Arabic one/two forms and counted nouns everywhere", () => {
    expect(bookingCount("ar", 1, "bk.results.nights")).toBe("ليلة واحدة");
    expect(bookingCount("ar", 2, "bk.results.nights")).toBe("ليلتان");
    expect(bookingCount("ar", 3, "bk.results.nights")).toContain("ليالٍ");
    expect(bookingCount("ar", 1, "bk.search.rooms")).toBe("غرفة واحدة");
    expect(bookingCount("ar", 2, "bk.search.guests")).toBe("ضيفان");
    for (const file of [
      "src/components/GuestBookingHistory.tsx",
      "src/routes/book.checkout.tsx",
      "src/routes/book.confirmation.$ref.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("bookingCount(lang,");
      expect(source).not.toMatch(
        /\} \{bc\("bk\.(results\.nights|search\.guests|search\.rooms)"\)\}/,
      );
    }
  });
});

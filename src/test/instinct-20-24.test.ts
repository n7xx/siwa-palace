import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { copyFor } from "@/lib/site-copy";

const source = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct 20-24", () => {
  it("#20 one clear room CTA, calendar labelled as calendar", () => {
    const book = source("src/routes/book.index.tsx");
    expect(book.match(/bk\.results\.viewRoom/g)).toHaveLength(1);
    expect(source("src/lib/booking/copy-dicts/en.ts")).toContain(
      '"bk.results.viewRoom": "View room and prices"',
    );
    expect(source("src/lib/booking/copy-dicts/en.ts")).toContain(
      '"bk.results.seeAvailability": "Availability calendar"',
    );
    expect(source("src/lib/booking/copy-dicts/ar.ts")).toContain("تقويم التوفر");
  });
  it("#21 no empty heading blocks on room cards", () => {
    const card = source("src/components/RoomCard.tsx");
    expect(card).toContain("room.amenities.length > 0");
    expect(card).toContain("pick(room.description, lang) &&");
    expect(source("src/routes/rooms.index.tsx")).not.toContain('<div className="my-5" />');
  });
  it("#22 neutral photo-coming-soon label without illustrative wording", () => {
    expect(copyFor("en", "room.photoBadge")).toBe("Photo coming soon");
    expect(copyFor("ar", "room.photoBadge")).toBe("الصورة قريبا");
  });
  it("#23 legal/payment note once per page, never on cards", () => {
    expect(source("src/components/RoomCard.tsx")).not.toContain("stay.rateNote");
    expect(source("src/components/BookingProperty.tsx")).not.toContain("stay.rateNote");
    expect(source("src/routes/rooms.index.tsx").match(/stay\.rateNote/g)).toHaveLength(1);
    expect(source("src/routes/book.index.tsx").match(/common\.money\.devNote/g)).toHaveLength(1);
  });
  it("#24 rooms lead does not imply unconfirmed info", () => {
    expect(copyFor("en", "stay.lead")).toBe("Rooms, prices and availability from the hotel.");
    expect(copyFor("ar", "stay.lead")).not.toContain("المنشورة حاليًا");
  });
});

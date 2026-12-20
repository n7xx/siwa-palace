import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { copyFor } from "@/lib/site-copy";
import { DEST_LIST } from "@/lib/editorial-media";
import { ROOM_REFERENCES } from "@/lib/room-reference-media";

function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct batch 3 public content", () => {
  it("#24 Rooms naming is unified in English and Arabic", () => {
    for (const key of ["nav.stay", "stay.title", "stay.roomsTitle", "home.stayEyebrow"] as const) {
      expect(copyFor("en", key)).toBe("Rooms");
      expect(copyFor("ar", key)).toBe("الغرف");
    }
    expect(copyFor("en", "home.stayCta")).toBe("View rooms");
    expect(copyFor("en", "stay.back")).toBe("Back to rooms");
    const rooms = source("src/routes/rooms.index.tsx");
    expect(rooms).toContain('"Rooms — Siwa Palace, Siwa Oasis"');
    expect(rooms).not.toContain("Accommodation");
    expect(source("src/lib/tuple-copy/en-listing.ts")).toContain('rooms: "Rooms"');
  });

  it("#17/#18/#19/#20 no empty headings, apology or repeated legal notes on room surfaces", () => {
    const rooms = source("src/routes/rooms.index.tsx");
    expect(rooms).not.toContain('c("room.photoNote")');
    expect(rooms).not.toContain('"room.layout"');
    expect(rooms).not.toContain('lead={l("roomNote")}');
    const detail = source("src/routes/rooms.$roomId.tsx");
    expect(detail).not.toContain('"room.layout"');
    expect(detail).not.toContain('l("roomNote")');
    expect(detail).toContain("room.amenities.length > 0");
    const card = source("src/components/BookingProperty.tsx");
    expect(card).not.toContain('l("roomNote")');
    expect(card).not.toContain('l("areaUnknown")');
    expect(source("src/components/RoomCard.tsx")).not.toContain('c("search.note")');
    expect(copyFor("en", "room.photoNote")).toBe("Illustrative photo, not Siwa Palace.");
    expect(copyFor("en", "gal.awaiting")).not.toMatch(/awaiting|upload/i);
    expect(copyFor("ar", "gal.awaiting")).not.toContain("بانتظار");
  });

  it("#23 USD explanation is factual and complete", () => {
    const note = copyFor("en", "stay.rateNote");
    expect(note).toContain("USD only");
    expect(note).toContain("No card is charged on this website");
    expect(note).toContain("remains to pay at the hotel");
    const book = source("src/lib/booking/copy-dicts/en.ts");
    expect(book).toContain("hotel sends a Tab payment link");
    expect(source("src/routes/book.index.tsx")).toContain('bc("common.money.devNote")');
  });

  it("#33/#57 footer names 4 Creative visibly and compacts image credits to a sources page", () => {
    const chrome = source("src/components/SiteChrome.tsx");
    expect(chrome).toContain(">4 Creative</span>");
    expect(chrome).toContain('href="https://www.facebook.com/4crevtive"');
    expect(chrome).toContain('to="/image-sources"');
    expect(chrome).not.toContain("EDITORIAL_CREDITS");
    expect(chrome).not.toContain("ROOM_REFERENCE_CREDITS");
    const page = source("src/routes/image-sources.tsx");
    expect(page).toContain("DEST_LIST");
    expect(page).toContain("ROOM_REFERENCES");
    expect(DEST_LIST.every((image) => image.credit.length > 0)).toBe(true);
    expect(ROOM_REFERENCES.every((photo) => photo.credit && photo.source)).toBe(true);
    expect(copyFor("en", "footer.imageSources")).toBe("Image sources");
    expect(copyFor("ar", "footer.imageSources")).toBe("مصادر الصور");
  });

  it("#50/#21 manage page keeps one short line and collapses payment details", () => {
    const manage = source("src/routes/manage.tsx");
    expect(manage).toContain("<details");
    expect(manage).toContain('bc("bk.manage.lookup")');
    expect(manage.indexOf("<details")).toBeLessThan(manage.indexOf('rc("paymentNote")'));
  });

  it("#56 only the header keeps the primary Request a stay button on the homepage", () => {
    const home = source("src/routes/index.tsx");
    // Hero and closing Request a stay are quiet links, not primary buttons:
    // neither enquire link sits in a hospitality-variant button.
    expect(home).not.toMatch(/variant="hospitality"[^>]*>\s*<Link to="\/book">/);
    const chrome = source("src/components/SiteChrome.tsx");
    // Header primary stays; footer banner is a quiet text link.
    expect(chrome).toContain('variant="hospitality"');
    expect(chrome).not.toContain("border-footer-accent bg-transparent px-6");
  });

  it("#63 gallery notice uses the illustrative strip pairing", () => {
    const gallery = source("src/routes/gallery.tsx");
    expect(gallery).toContain("photo-disclosure-strip");
    expect(gallery).toContain("photo-disclosure-strip px-5 py-3 text-center text-xs");
    expect(gallery).not.toContain("bg-secondary px-5 py-3");
    expect(source("src/styles.css")).toContain(".photo-disclosure-strip {");
    expect(gallery).not.toContain('c("room.photoNote")');
  });
});

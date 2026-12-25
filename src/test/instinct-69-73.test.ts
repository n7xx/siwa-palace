import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { bookingCount } from "@/lib/booking/copy";
import { loadBookingCopy } from "@/lib/booking/copy-loader";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { copyFor } from "@/lib/site-copy";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

beforeAll(async () => {
  await Promise.all([loadBookingCopy("ar"), loadAllTupleCopy()]);
});

describe("Instinct #69-#73 (current numbering)", () => {
  it("#69 homepage keeps one primary Request a stay in the header; hero and closing are quiet links", () => {
    const home = source("src/routes/index.tsx");
    expect(home).not.toMatch(/variant="hospitality"[^>]*>\s*<Link to="\/book">/);
    expect(home.match(/variant="link"/g)?.length).toBeGreaterThanOrEqual(2);
    const chrome = source("src/components/SiteChrome.tsx");
    // Desktop header primary; footer banner and guest list stay quiet text links.
    expect(chrome.match(/variant="hospitality"/g)).toHaveLength(2); // desktop + mobile menu
    expect(chrome).toContain('variant="link"');
  });

  it("#70 footer image credit is one short line linking to the sources page", () => {
    const chrome = source("src/components/SiteChrome.tsx");
    expect(chrome).toContain('to="/image-sources"');
    expect(chrome).not.toContain("EDITORIAL_CREDITS");
    expect(chrome).not.toContain("ROOM_REFERENCE_CREDITS");
    expect(copyFor("en", "footer.imagery").length).toBeLessThan(120);
    expect(source("src/routes/image-sources.tsx")).not.toContain("DEST_LIST");
  });

  it("#71 nights, rooms and guests pluralize by count in English and Arabic, including checkout and confirmation", () => {
    expect(bookingCount("en", 1, "bk.results.nights")).toBe("1 night");
    expect(bookingCount("en", 2, "bk.results.nights")).toBe("2 nights");
    expect(bookingCount("en", 1, "bk.search.rooms")).toBe("1 room");
    expect(bookingCount("en", 2, "bk.search.rooms")).toBe("2 rooms");
    expect(bookingCount("ar", 1, "bk.results.nights")).toContain("ليلة");
    expect(bookingCount("ar", 2, "bk.results.nights")).toContain("ليلتان");
    expect(bookingCount("ar", 2, "bk.search.rooms")).toContain("غرفتان");
    for (const path of [
      "src/routes/book.checkout.tsx",
      "src/routes/book.confirmation.$ref.tsx",
      "src/components/GuestBookingHistory.tsx",
    ]) {
      const text = source(path);
      expect(text).toContain("bookingCount(");
      expect(text).not.toMatch(/\{[a-zA-Z_.+ ]+\} \{bc\("bk\.(results\.nights|search\.rooms)"/);
    }
  });

  it("#72 gallery and destination images always carry descriptive alt text", () => {
    const gallery = source("src/routes/gallery.tsx");
    expect(gallery).toContain('alt: importedText(room.name, lang) || c("room.photos")');
    expect(gallery).not.toContain("alt: c(photo.altKey)");
    expect(gallery).not.toContain("alt: c(d.caption)");
    expect(gallery).toContain("alt={it.alt || \"Siwa Palace, Siwa Oasis\"}");
    expect(gallery).toContain('alt={cur.alt || "Siwa Palace, Siwa Oasis"}');
    const destination = source("src/routes/destination.tsx");
    expect(destination).toContain("alt={text(`${place.id}.name`)}");
    expect(destination).not.toContain('alt=""');
  });

  it("#73 only the responsive header pair renders the theme toggle, never a second footer copy", () => {
    const chrome = source("src/components/SiteChrome.tsx");
    // Desktop utility bar (hidden below lg) + mobile header (lg:hidden):
    // display:none removes the hidden one from the accessibility tree.
    expect(chrome.match(/<ThemeToggle \/>/g)).toHaveLength(2);
    const footer = chrome.slice(chrome.indexOf("export function Footer"));
    expect(footer).not.toContain("<ThemeToggle />");
  });
});

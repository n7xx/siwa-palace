import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { uploadValidationCode } from "@/lib/api/contracts";
import { bookingCopy, bookingCount } from "@/lib/booking/copy";
import { loadBookingCopy } from "@/lib/booking/copy-loader";

const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct current #15-#19", () => {
  beforeAll(async () => {
    await loadBookingCopy("ar");
  });

  it("#15 gallery upload shows limits, distinct refusals and clears stale errors", () => {
    const gallery = read("src/routes/_authenticated/admin.gallery.tsx");
    expect(gallery).toContain('dc("uploadHint")');
    expect(gallery).toContain('delete next["file"]');
    expect(uploadValidationCode({ type: "image/gif", size: 10 })).toBe("unsupported_media_type");
    expect(uploadValidationCode({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).toBe(
      "file_too_large",
    );
    expect(uploadValidationCode({ type: "image/png", size: 1024 })).toBeNull();
  });

  it("#16 empty search states explain the next step with an icon", () => {
    const book = read("src/routes/book.index.tsx");
    expect(book).toContain("CalendarSearch");
    expect(book).toContain('role="status"');
    expect(book.match(/bk\.results\.emptyPrompt/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("#17 every remaining booking summary uses plural count labels", () => {
    expect(bookingCount("en", 1, "bk.results.nights")).toBe("1 night");
    expect(bookingCount("en", 1, "bk.search.guests")).toBe("1 Guest");
    expect(bookingCount("en", 1, "bk.search.rooms")).toBe("1 room");
    for (const path of [
      "src/components/GuestBookingHistory.tsx",
      "src/routes/book.checkout.tsx",
      "src/routes/book.confirmation.$ref.tsx",
    ]) {
      const source = read(path);
      expect(source).toContain("bookingCount(");
      expect(source).not.toMatch(/\{\s*(?:res|reservation)?\.?nights\s*\}\s*\{bc\(/);
      expect(source).not.toMatch(/\{\s*(?:res\.)?rooms\s*\}\s*\{bc\("bk\.search\.rooms"\)\}/);
    }
  });

  it("#18 filters wait for searched results and default to all categories", () => {
    const book = read("src/routes/book.index.tsx");
    expect(book).toContain("const showFilters =\n    searched &&");
    expect(book).toContain('<option value="">{bc("bk.results.allCategories")}</option>');
  });

  it("#19 max nightly price label is short, wraps and keeps currency in the field", () => {
    expect(bookingCopy("ar", "bk.results.maxPrice")).toBe("أقصى سعر لليلة");
    expect(bookingCopy("en", "bk.results.maxPrice")).toBe("Max nightly price");
    const book = read("src/routes/book.index.tsx");
    expect(book).not.toContain('{bc("bk.results.maxPrice")} ({currency})');
    expect(book).toContain("whitespace-normal");
    expect(book).toContain("placeholder={currency}");
    expect(book).toContain("w-full min-w-0 max-w-full sm:w-48 sm:min-w-40");
  });
});

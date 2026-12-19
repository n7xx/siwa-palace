import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("Instinct #74-#78 residual fixes", () => {
  it("#74 footer reserves clearance so the floating support button covers no content", () => {
    expect(read("src/components/SiteChrome.tsx")).toContain("support-safe-footer bg-footer");
    const css = read("src/styles.css");
    expect(css).toContain(".support-safe-footer");
    expect(css).toContain("padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px))");
    expect(css).toContain("calc(96px + env(safe-area-inset-bottom, 0px))");
  });

  it("#75 max-price filter is labelled and never truncated on small screens", () => {
    const book = read("src/routes/book.index.tsx");
    expect(book).toContain('bc("bk.results.maxPrice")');
    expect(book).toContain("min-w-0 flex-1 flex-col");
    expect(book).toContain("w-full min-w-0 max-w-full sm:w-48 sm:min-w-40");
    expect(book).not.toContain('placeholder={bc("bk.results.maxPrice")');
  });

  it("#76 illustrative strip uses warm site colors on every page that shows it", () => {
    for (const page of [
      "src/routes/gallery.tsx",
      "src/routes/rooms.index.tsx",
      "src/routes/about.tsx",
      "src/routes/contact.tsx",
      "src/routes/destination.tsx",
    ]) {
      expect(read(page)).toContain("illustrative-strip");
      expect(read(page)).not.toContain("bg-secondary px-5 py-3");
    }
    const css = read("src/styles.css");
    expect(css).toContain(".illustrative-strip");
    expect(css).toContain("var(--brand-terracotta) 14%");
    expect(css).toContain("color: var(--brand-earth)");
    expect(css).toContain(".dark .illustrative-strip");
  });

  it("#77 nights validation is human and attached to the max-nights field", () => {
    const rates = read("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain('local["minNights"] = dc("saveErrorMinNights")');
    expect(rates).toContain('local["maxNights"] = dc("saveErrorMaxNights")');
    const crud = read("backend/src/routes/admin-crud.ts");
    expect(crud).not.toContain("maxNights must be >= minNights");
    expect(crud).toContain("Maximum stay must be at least the minimum stay.");
    expect(crud).toContain('path: ["maxNights"]');
  });

  it("#78 pending reservations never count under confirmed-with-balance", () => {
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain(
      'r.status === "confirmed" && reservationFinance(data, r).balanceMinor > 0',
    );
    expect(page).toContain('status === "pending"');
    expect(page).toContain("isPendingReservationStatus(r.status)");
  });
});

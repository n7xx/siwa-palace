import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { saveErrorInfo } from "@/lib/save-errors";
import { loadTupleCopy } from "@/lib/tuple-copy";

const source = (path: string) => readFileSync(path, "utf8");

describe("Instinct 75-77 strict gaps", () => {
  beforeAll(async () => {
    await loadTupleCopy("ar");
  });
  it("#75 max-price field cannot clip on narrow screens", () => {
    const book = source("src/routes/book.index.tsx");
    expect(book).toContain("grid w-full min-w-0 grid-cols-1 items-end gap-3 sm:w-auto");
    expect(book).toContain("flex min-w-0 flex-col");
    expect(book).toContain("w-full min-w-0 max-w-full sm:w-48");
    expect(book).not.toContain("w-48 min-w-40");
  });

  it("#76 every photo disclosure strip uses one site-palette style", () => {
    for (const path of [
      "src/routes/about.tsx",
      "src/routes/destination.tsx",
      "src/routes/gallery.tsx",
      "src/routes/rooms.index.tsx",
    ]) {
      expect(source(path)).toContain("photo-disclosure-strip");
    }
    const styles = source("src/styles.css");
    expect(styles).toContain(".photo-disclosure-strip");
    expect(styles).toContain(
      "background: color-mix(in oklab, var(--brand-terracotta) 14%, var(--background))",
    );
    expect(styles).toContain("color: var(--brand-earth)");
  });

  it("#77 server night-range errors are human and field-specific", () => {
    const min = saveErrorInfo(
      { code: "invalid_body", fields: [{ path: "minNights", code: "too_small" }] },
      "ar",
      { context: "rate-plan" },
    );
    const max = saveErrorInfo(
      { code: "invalid_body", fields: [{ path: "maxNights", code: "custom" }] },
      "ar",
      { context: "rate-plan" },
    );
    expect(min.fieldErrors["minNights"]).toContain("ليلة واحدة على الأقل");
    expect(max.fieldErrors["maxNights"]).toContain("ما يقلش عن الحد الأدنى");
    expect(source("backend/src/routes/admin-crud.ts")).toContain('path: ["maxNights"]');
  });
});

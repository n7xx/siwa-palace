import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const adminUi = readFileSync("src/components/admin/AdminUI.tsx", "utf8");
const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");

describe("edit room category dialog UI", () => {
  it("keeps localized language choices in one scrollable non-overlapping row", () => {
    expect(adminUi).toContain("overflow-x-auto");
    expect(adminUi).toContain("min-h-8 shrink-0 whitespace-nowrap rounded-full");
    expect(adminUi).toContain("min-w-40 shrink-0 rounded-full");
    expect(adminUi).toContain(
      "rounded-[1.5rem] border border-copper/25 bg-gradient-to-br from-card to-copper/5",
    );
  });

  it("edits categories in the single inventory view without a UUID title", () => {
    expect(inventory).toContain('id="room-categories"');
    expect(inventory).not.toContain('dc("categoryPhotos")');
    expect(inventory).toContain('dc("fixedCategoriesHint")');
    expect(inventory).not.toContain("subtitle={cat.id}");
  });
});

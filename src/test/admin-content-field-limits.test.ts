import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Server caps in backend admin-crud: site contactAddress, gallery alt,
// and inventory block reason are shortText(300), room category beds is
// shortText(200), and the physical room label caps at 120. Those five
// admin editors declared no limit, so an over-long value travelled to
// the server and came back as a generic failure instead of stopping on
// the field. The comma-joined amenities editors stay uncapped here
// because the server limit is per item (120, up to 100 items), not on
// the joined text.
function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function count(text: string, pattern: RegExp) {
  return (text.match(pattern) ?? []).length;
}

describe("admin content field limits match the server caps", () => {
  it("published address editor stops typing at 300", () => {
    const text = source("src/routes/_authenticated/admin.settings.tsx");
    expect(count(text, /value=\{s\.contact\.address\}/g)).toBe(1);
    expect(count(text, /maxLength=\{300\}/g)).toBe(1);
  });

  it("gallery alt text editor stops typing at 300", () => {
    const text = source("src/routes/_authenticated/admin.gallery.tsx");
    expect(count(text, /value=\{editing\.alt\}/g)).toBe(1);
    expect(count(text, /maxLength=\{300\}/g)).toBe(1);
  });

  it("inventory beds, room label, and block reason stop at their caps", () => {
    const text = source("src/routes/_authenticated/admin.inventory.tsx");
    expect(count(text, /value=\{c\.beds\}/g)).toBe(1);
    expect(count(text, /maxLength=\{200\}/g)).toBe(2);
    expect(count(text, /value=\{r\.label\}/g)).toBe(1);
    expect(count(text, /maxLength=\{120\}/g)).toBe(2);
    expect(count(text, /value=\{b\.reason\}/g)).toBe(1);
    // Block reason plus the category description (Instinct #49 cap).
    expect(count(text, /maxLength=\{300\}/g)).toBe(2);
  });
});

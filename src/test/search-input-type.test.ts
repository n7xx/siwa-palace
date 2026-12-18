import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const plainSearchSurfaces = [
  "src/components/GuestBookingHistory.tsx",
  "src/routes/_authenticated/admin.payments.tsx",
  "src/routes/_authenticated/admin.reservations.tsx",
  "src/routes/_authenticated/admin.rooms.tsx",
];

// cmdk owns the country pickers' input: it hardcodes type="text",
// autoComplete="off" and role="combobox", and its types omit `type`.
// Those fields only gain the mobile search keyboard action.
const comboboxSearchSurfaces = [
  "src/components/CountryPicker.tsx",
  "src/components/PhoneInput.tsx",
];

describe("search input type", () => {
  it("every plain search field is a real search input, not plain text", () => {
    for (const path of plainSearchSurfaces) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      expect(source, path).toContain('type="search"');
      expect(source, path).toContain('autoComplete="off"');
      expect(source, path).toContain('enterKeyHint="search"');
    }
  });

  it("combobox search fields keep cmdk semantics and gain the search key hint", () => {
    for (const path of comboboxSearchSurfaces) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      expect(source, path).toContain('enterKeyHint="search"');
      expect(source, path).not.toContain('type="search"');
    }
  });

  it("decorative search icons stay hidden from assistive tech", () => {
    for (const path of [
      "src/components/GuestBookingHistory.tsx",
      "src/components/ui/command.tsx",
      "src/routes/_authenticated/admin.payments.tsx",
      "src/routes/_authenticated/admin.reservations.tsx",
    ]) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      expect(source, path).toMatch(/<Search\s+aria-hidden/);
    }
  });
});

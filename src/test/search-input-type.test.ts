import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const searchSurfaces = [
  "src/components/CountryPicker.tsx",
  "src/components/GuestBookingHistory.tsx",
  "src/components/PhoneInput.tsx",
  "src/routes/_authenticated/admin.payments.tsx",
  "src/routes/_authenticated/admin.reservations.tsx",
  "src/routes/_authenticated/admin.rooms.tsx",
];

describe("search input type", () => {
  it("every search field is a real search input, not plain text", () => {
    for (const path of searchSurfaces) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      expect(source, path).toContain('type="search"');
      expect(source, path).toContain('autoComplete="off"');
      expect(source, path).toContain('enterKeyHint="search"');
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

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Admin editors collect business and guest data, never the signed-in
// admin's own details. Without autoComplete="off" the browser offers
// the admin's personal name, email, and phone into guest records and
// the hotel's published contact fields. Phone and URL fields also
// rendered as plain text, losing tel/url semantics and the matching
// mobile keyboard, and URL fields were spellchecked as prose.
const surfaces: Record<string, { off: number; tel?: number; url?: number; spell?: number }> = {
  // guest name, email, phone, arrival time, requests in a manual booking
  "src/components/admin/ManualBookingModal.tsx": { off: 6, tel: 1 },
  // reply-to and staff alert addresses
  "src/routes/_authenticated/admin.emails.tsx": { off: 2 },
  // gallery media URL, alt text, and category slug (also not prose)
  "src/routes/_authenticated/admin.gallery.tsx": { off: 3, url: 1, spell: 2 },
  // category beds, physical room label, and inventory block reason
  "src/routes/_authenticated/admin.inventory.tsx": { off: 3 },
  // published contact email and phone
  "src/routes/_authenticated/admin.rates.tsx": { off: 2, tel: 1 },
  // room image URL, plus the room search field
  "src/routes/_authenticated/admin.rooms.tsx": { off: 2, url: 1 },
  // published contact phone, email, address, and map URL
  "src/routes/_authenticated/admin.settings.tsx": { off: 4, tel: 1, url: 1 },
};

describe("admin contact input semantics", () => {
  it("business and guest fields opt out of personal autofill with tel/url types", () => {
    for (const [path, expected] of Object.entries(surfaces)) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      const off = source.match(/autoComplete="off"/g) ?? [];
      expect(off.length, path).toBe(expected.off);
      if (expected.tel) {
        expect(source.match(/type="tel"/g) ?? [], path).toHaveLength(expected.tel);
        expect(source.match(/inputMode="tel"/g) ?? [], path).toHaveLength(expected.tel);
      }
      if (expected.url) {
        expect(source.match(/type="url"/g) ?? [], path).toHaveLength(expected.url);
        expect(source.match(/inputMode="url"/g) ?? [], path).toHaveLength(expected.url);
        expect(source.match(/spellCheck=\{false\}/g) ?? [], path).toHaveLength(
          expected.spell ?? expected.url,
        );
      }
    }
  });
});

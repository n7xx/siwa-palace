import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Every server email schema caps addresses at 254 characters (booking
// guest and lookup, contact, staff invitation, booking and
// notification settings). Checkout, manual booking, contact, and the
// email settings already stopped typing there, but the auth form,
// booking lookup, confirmation lookup, staff invite, and the two
// published contact email editors declared no limit, so an over-long
// address travelled to the server and came back as a generic failure
// instead of stopping on the field.
const surfaces = [
  "src/components/AuthForm.tsx",
  "src/components/admin/ManualBookingModal.tsx",
  "src/routes/_authenticated/admin.emails.tsx",
  "src/routes/_authenticated/admin.rates.tsx",
  "src/routes/_authenticated/admin.settings.tsx",
  "src/routes/_authenticated/admin.users.tsx",
  "src/routes/book.checkout.tsx",
  "src/routes/book.confirmation.$ref.tsx",
  "src/routes/manage.tsx",
];

describe("email field limits match the server cap", () => {
  it("every email input stops typing at 254", () => {
    for (const path of surfaces) {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      // Identifier fields switch between email and username, so their
      // email type and 254 cap appear inside ternaries.
      const emails = source.match(/type="email"|type=\{[^}]*"email"/g) ?? [];
      const caps = source.match(/maxLength=\{254\}|\? 254 :/g) ?? [];
      expect(emails.length, path).toBeGreaterThan(0);
      expect(caps.length, path).toBe(emails.length);
    }
  });
});

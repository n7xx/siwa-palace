import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Server caps: booking-settings contactPhone is shortText(40), the site
// contact map URL and every media reference cap at 2048, and the reauth
// password schema caps at 128. The admin editors for those fields
// declared no limit, so an over-long value travelled to the server and
// came back as a generic failure instead of stopping on the field.
function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function count(text: string, pattern: RegExp) {
  return (text.match(pattern) ?? []).length;
}

describe("admin contact and reauth field limits match the server caps", () => {
  it("published phone editors stop typing at 40", () => {
    for (const path of [
      "src/routes/_authenticated/admin.rates.tsx",
      "src/routes/_authenticated/admin.settings.tsx",
    ]) {
      const text = source(path);
      expect(count(text, /type="tel"/g), path).toBe(1);
      expect(count(text, /maxLength=\{40\}/g), path).toBe(1);
    }
  });

  it("map and media URL editors stop typing at 2048", () => {
    for (const path of [
      "src/routes/_authenticated/admin.gallery.tsx",
      "src/routes/_authenticated/admin.settings.tsx",
    ]) {
      const text = source(path);
      expect(count(text, /type="url"/g), path).toBe(1);
      expect(count(text, /maxLength=\{2048\}/g), path).toBe(1);
    }
  });

  it("reauth password fields stop typing at 128", () => {
    const text = source("src/routes/_authenticated/admin.users.tsx");
    // Create-user and reset-password dialogs share one temporary
    // password component (rendered twice). Every sensitive operation
    // adds its own Siwa password confirmation field: create, invite,
    // resend, revoke role, revoke sessions, delete, reset, disable or
    // enable, and the edit-profile email change. Every password
    // field on the page caps at 128.
    expect(count(text, /<TemporaryPasswordField/g)).toBe(2);
    expect(count(text, /type="password"/g)).toBe(10);
    expect(count(text, /maxLength=\{128\}/g)).toBe(10);
    expect(count(text, /autoComplete="current-password"/g)).toBe(9);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adminPageAccess } from "@/lib/admin-access";

const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct 54-56 strict gaps", () => {
  it("#54 puts one short line above the manage form and collapses payment details", () => {
    const manage = read("src/routes/manage.tsx");
    expect(manage.indexOf('bc("bk.manage.lookupShort")')).toBeLessThan(manage.indexOf("<form"));
    expect(manage).toContain('bc("bk.manage.paymentDetails")');
    expect(manage.indexOf("<details")).toBeLessThan(manage.indexOf('rc("paymentNote")'));
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      const dict = read(`src/lib/booking/copy-dicts/${lang}.ts`);
      expect(dict).toContain('"bk.manage.lookupShort"');
      expect(dict).toContain('"bk.manage.paymentDetails"');
    }
  });

  it("#55 explains missing translations visibly, not with a bare mark", () => {
    const ui = read("src/components/admin/AdminUI.tsx");
    expect(ui).toContain("id={`${fieldId}-missing-languages`}");
    expect(ui).toContain('d("translationMissingHint")');
    expect(ui).toContain("aria-describedby={missing.length > 0");
    expect(ui).not.toContain('{missing.includes(l.code) ? " !"');
  });

  it("#56 default-denies nested and unknown dashboard paths for staff/viewer", () => {
    for (const roles of [["staff"], ["viewer"]] as const) {
      for (const path of [
        "/admin/rates",
        "/admin/settings/anything",
        "/admin/audit/",
        "/admin/emails",
        "/admin/unknown-page",
      ]) {
        expect(adminPageAccess(path, roles)).toBe("forbidden");
      }
      expect(adminPageAccess("/admin/reservations", roles)).toBe("allowed");
    }
    expect(adminPageAccess("/admin/unknown-page", ["admin"])).toBe("allowed");
  });
});

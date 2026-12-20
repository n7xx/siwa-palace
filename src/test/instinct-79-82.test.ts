import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatMoney } from "@/lib/currency";
import { formatMinor } from "@/lib/booking/copy";
import { guestData as arGuest } from "@/lib/tuple-copy/ar";
import { guestData as deGuest } from "@/lib/tuple-copy/de";
import { guestData as enGuest } from "@/lib/tuple-copy/en-guest";
import { guestData as esGuest } from "@/lib/tuple-copy/es";
import { guestData as frGuest } from "@/lib/tuple-copy/fr";
import { guestData as itGuest } from "@/lib/tuple-copy/it";
import { guestData as ruGuest } from "@/lib/tuple-copy/ru";

const read = (path: string) => readFileSync(path, "utf8");
const guestLocales = [enGuest, arGuest, deGuest, esGuest, frGuest, itGuest, ruGuest];

describe("Instinct 79-82", () => {
  it("79: one custom error only in Settings and New offline booking", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).toContain("noValidate");
    expect(settings).toContain('type="submit"');
    expect(settings).toContain("clearError");
    // Field errors render on the fields; the toast is only for a
    // refusal that carries no field errors.
    expect(settings).toContain("if (Object.keys(fieldErrors).length)");
    expect(settings.indexOf("setErrors(fieldErrors)")).toBeLessThan(
      settings.lastIndexOf("showSaveErrorToast"),
    );

    const manual = read("src/components/admin/ManualBookingModal.tsx");
    expect(manual).toContain("noValidate");
    // The always-visible hints are suppressed when the same text is
    // already shown as the single role=alert error.
    expect(manual).toContain('error !== o("externalReferenceHint")');
    expect(manual).toContain('error !== o("contactHint")');
    expect(manual).toContain("error !== confirmBlockedMessage");
    expect(manual.match(/role="alert"/g)?.length).toBeGreaterThan(0);
  });

  it("80: one Arabic price form, no scrambled US$ in RTL text", () => {
    expect(formatMoney(2.28, "ar")).toBe("2.28 دولار أمريكي");
    expect(formatMinor(228, "ar")).toBe("2.28 دولار أمريكي");
    expect(formatMoney(2.28, "ar")).not.toContain("US$");
    expect(formatMoney(120, "en")).toContain("120.00");
    const card = read("src/components/RoomPriceSummary.tsx");
    expect(card).toContain("<bdi");
    const room = read("src/routes/rooms.$roomId.tsx");
    expect(room).toContain("RoomPriceSummary");
  });

  it("81: save buttons stay disabled until a change, saved message after", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).toContain("disabled={saving || !dirty}");
    expect(settings).toContain('toast.show(t("admin.settingsSaved"))');
    expect(settings).toContain("markClean()");

    const gallery = read("src/routes/_authenticated/admin.gallery.tsx");
    expect(gallery).toContain(
      "disabled={busy || formValuesEqual(editingCategory, categoryInitial)}",
    );
    expect(gallery).toContain(
      "disabled={busy || uploading || formValuesEqual(editing, editingInitial)}",
    );
    expect(gallery).toContain('toast.show(t("admin.settingsSaved"))');

    const rates = read("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain("disabled={busy || !settingsDirty}");
    expect(rates).toContain("disabled={saving || !dirty}");
    expect(rates).toContain('show(bc("adm.rates.saved"))');
    expect(rates).toContain("markClean()");
  });

  it("82: first sign-in explains the temporary password and its rules", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).toContain('"changePasswordTitle"');
    expect(form).toContain('ac("changePasswordHint")');
    expect(form).toContain('ac("passwordHint12")');
    expect(form).toContain('ac("passwordMismatch")');
    expect(form).toContain('ac("passwordSameAsTemporary")');
    expect(form).toContain("changeFieldErrors");
    expect(form).toContain("aria-invalid={!!changeFieldErrors.new}");
    for (const data of guestLocales) {
      expect(data.changePasswordTitle.trim()).toBeTruthy();
      expect(data.changePasswordRequirements).toMatch(/12|١٢/);
      expect(data.passwordMismatch.trim()).toBeTruthy();
      expect(data.passwordSameAsTemporary.trim()).toBeTruthy();
    }
    expect(arGuest.changePasswordTitle).toContain("مؤقتة");
    expect(enGuest.changePasswordTitle.toLowerCase()).toContain("temporary");
    expect(enGuest.changePasswordRequirements).toContain("At least 12 characters");
    expect(enGuest.changePasswordRequirements).toContain("different from the temporary password");
  });
});

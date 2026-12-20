import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guestData as arGuest } from "@/lib/tuple-copy/ar";
import { guestData as deGuest } from "@/lib/tuple-copy/de";
import { guestData as enGuest } from "@/lib/tuple-copy/en-guest";
import { guestData as esGuest } from "@/lib/tuple-copy/es";
import { guestData as frGuest } from "@/lib/tuple-copy/fr";
import { guestData as itGuest } from "@/lib/tuple-copy/it";
import { guestData as ruGuest } from "@/lib/tuple-copy/ru";

const read = (path: string) => readFileSync(path, "utf8");
const guestLocales = [enGuest, arGuest, deGuest, esGuest, frGuest, itGuest, ruGuest];

describe("Instinct 81-83 strict gaps", () => {
  it("81: save stays disabled until a real change and while gallery media uploads", () => {
    expect(read("src/routes/_authenticated/admin.settings.tsx")).toContain(
      "disabled={saving || !dirty}",
    );
    const rates = read("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain("disabled={busy || !settingsDirty}");
    expect(rates).toContain("disabled={saving || !dirty}");
    const gallery = read("src/routes/_authenticated/admin.gallery.tsx");
    expect(gallery).toContain(
      "disabled={busy || formValuesEqual(editingCategory, categoryInitial)}",
    );
    expect(gallery).toContain(
      "disabled={busy || uploading || formValuesEqual(editing, editingInitial)}",
    );
  });

  it("82: first sign-in says the password is temporary and lists every requirement", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).toContain('"changePasswordTitle"');
    expect(form).toContain('ac("changePasswordHint")');
    expect(form).toContain('ac("changePasswordRequirements")');
    expect(form).toContain('"auth-new-password-hint auth-error"');
    expect(form).toContain('id="auth-new-password-hint"');
    for (const data of guestLocales) {
      expect(data.changePasswordTitle.trim()).toBeTruthy();
      expect(data.changePasswordRequirements).toMatch(/12|١٢/);
      expect(data.changePasswordRequirements.length).toBeGreaterThan(45);
    }
    expect(arGuest.changePasswordTitle).toBe("كلمة مرورك مؤقتة، اختر واحدة جديدة");
    expect(arGuest.changePasswordRequirements).toContain("مختلفة عن كلمة المرور المؤقتة");
    expect(enGuest.changePasswordRequirements).toContain("different from the temporary password");
  });

  it("83: create and invite role selects describe only the selected role", () => {
    const users = read("src/routes/_authenticated/admin.users.tsx");
    expect(users).toContain('roleDescription("create-role-description", createRole)');
    expect(users).toContain('roleDescription("invite-role-description", newRole)');
    expect(users).toContain('aria-describedby="create-role-description"');
    expect(users).toContain('aria-describedby="invite-role-description"');
    expect(users).toContain("dc(`${selected}Permissions`)");
    expect(users).not.toContain('(["viewer", "staff", "admin"] as const).map');
  });
});

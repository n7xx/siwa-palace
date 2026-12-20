import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const settings = readFileSync(
  join(process.cwd(), "src/routes/_authenticated/admin.settings.tsx"),
  "utf8",
);

describe("settings workspace premium UI", () => {
  it("uses a sticky section nav with anchors instead of a generic hero", () => {
    expect(settings).toContain('className="sticky top-[4.75rem] z-20 lg:top-24"');
    expect(settings).toContain("href={`#${section.id}`}");
    for (const id of ["settings-operations", "settings-contact", "settings-policy"]) {
      expect(settings).toContain(`id: "${id}"`);
      expect(settings).toContain(`id="${id}"`);
    }
    expect(settings).toContain("IntersectionObserver");
    expect(settings).toContain('aria-current={active ? "true" : undefined}');
    expect(settings).toContain("bg-gradient-to-br from-copper/20 via-copper to-primary");
    expect(settings).not.toContain("size-14");
  });

  it("derives completion, section counts and dirty dots from real values", () => {
    expect(settings).toContain("s.taxPercent > 0");
    expect(settings).toContain("timeOk(s.checkInTime)");
    expect(settings).toContain("depositCategories.every");
    expect(settings).toContain("policyLanguages > 0");
    expect(settings).toContain('role="progressbar"');
    expect(settings).toContain("aria-valuenow={completionPercent}");
    expect(settings).toContain("JSON.stringify(s.contact) !== JSON.stringify(saved.contact)");
    expect(settings).toContain("section.changed");
    expect(settings).toContain("const errorCount = Object.keys(errors).length");
  });

  it("lays fields out as label and control rows in one divided workspace", () => {
    expect(settings).toContain("function SettingRow");
    expect(settings).toContain("sm:grid-cols-[13rem_minmax(0,1fr)]");
    expect(settings).toContain("divide-y divide-border/70");
    expect(settings).toContain("lg:grid-cols-[13.5rem_minmax(0,1fr)]");
    expect(settings).toContain("scroll-mt-36");
    expect(settings).toContain("lg:scroll-mt-24");
  });

  it("keeps the deposit source integrated and read only in operations", () => {
    expect(settings).toContain('dc("saveFieldDepositPercent")');
    expect(settings).toContain('dc("depositSingleSourceHint")');
    expect(settings).toContain("canonicalRoomCategories(bookingData.categories).map");
    expect(settings).toContain("category.depositPercent ?? 0");
    expect(settings).not.toContain('t("admin.depositPercent")');
    expect(settings.indexOf('dc("depositSingleSourceHint")')).toBeLessThan(
      settings.indexOf('id="settings-contact"'),
    );
  });

  it("preserves sync, validation, save, export and localized policy behavior", () => {
    expect(settings).toContain("useSyncedForm<Settings>(data.settings)");
    expect(settings).toContain("markClean()");
    expect(settings).toContain('toast.show(t("admin.settingsSaved"))');
    expect(settings).toContain("disabled={saving || !dirty}");
    expect(settings).toContain("showSaveErrorToast");
    expect(settings).toContain("missingContact");
    expect(settings).toContain('role="alert"');
    expect(settings).toContain("<AdminExportButtons");
    expect(settings).toContain("exportJson");
    expect(settings).toContain("<LocalizedField");
    expect(settings).toContain("maxLength={1000}");
    expect(settings).toContain("sticky bottom-3");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { pickAdminName } from "@/lib/i18n";
import { activityLabel, dashboardCopyFor } from "@/lib/dashboard-copy";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("retest dashboard fixes", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("never falls back to a room UUID in another locale", () => {
    const name = { en: "U15A Synthetic Double" };
    expect(pickAdminName(name, "fr", "Room types")).toBe("U15A Synthetic Double");
    expect(pickAdminName({}, "ar", "أنواع الغرف")).toBe("أنواع الغرف");
    const overview = read("src/routes/_authenticated/admin.index.tsx");
    expect(overview).not.toContain("pick(c.name, lang) || c.id");
    expect(overview).toContain("pickAdminName(c.name, lang");
  });

  it("localizes activity codes instead of showing raw codes", () => {
    const en = (k: Parameters<typeof dashboardCopyFor>[1]) => dashboardCopyFor("en", k);
    const ar = (k: Parameters<typeof dashboardCopyFor>[1]) => dashboardCopyFor("ar", k);
    expect(activityLabel(en, "reservation.status_changed")).toBe("Reservation status changed");
    expect(activityLabel(ar, "email_preview.sent")).toBe("تم إرسال معاينة الإيميل");
    expect(activityLabel(en, "room_categories.updated")).toBe("Record updated");
    expect(activityLabel(en, "unknown.code_here")).not.toContain("_");
    expect(activityLabel(en, "unknown.code_here")).not.toContain(".");
  });

  it("guards cancelled payment UI while keeping refunds available", () => {
    const s = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(s).toContain(
      'const payable = ["pending", "awaiting_payment", "payment_failed", "confirmed"]',
    );
    expect(s).toContain('new Error("reservation_not_payable")');
    expect(s).toContain("{payable && (");
    const saveErrors = read("src/lib/save-errors.ts");
    expect(saveErrors).toContain("reservation_not_payable");
    expect(saveErrors).toContain("saveErrorReservationNotPayable");
    expect(s).toContain('dc("paymentNotPayable")');
    expect(s).toContain("financial.refundAvailable > 0");
  });

  it("flag state is keyed by language code", () => {
    const dialog = read("src/components/LanguagePickerDialog.tsx");
    const chrome = read("src/components/SiteChrome.tsx");
    expect(dialog).toContain("loaded.code === code");
    expect(dialog).not.toContain("if (src) return;");
    expect(chrome).toContain("extraFlag?.code === current.flag");
  });

  it("deferred public stream does not pin Live to connecting and reconnect uses a fresh signal", () => {
    const s = read("src/lib/backend/realtime.ts");
    expect(s).toContain('if (staffStream) setState("connecting");');
    expect(s).toContain("let controller = new AbortController();");
    expect(s).toContain("controller = new AbortController();");
    expect(s).toContain("retryHandlers.add(retry);");
    expect(s).toContain("setTimeout(() => controller.abort(), 8_000)");
    const shared = read("src/lib/backend/realtime-shared.ts");
    expect(shared).toContain('values.includes("live")');
    expect(shared).not.toContain('values.every((v) => v === "live")');
  });

  it("occupancy chart shows every day label", () => {
    const s = read("src/routes/_authenticated/admin.index.tsx");
    expect(s).toContain("interval={0}");
    expect(s).not.toContain('interval="preserveStartEnd"');
  });
});

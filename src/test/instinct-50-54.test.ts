import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { bookingCount } from "@/lib/booking/copy";
import { loadBookingCopy } from "@/lib/booking/copy-loader";
import { mergeTranslations } from "@/lib/translation-rules";

const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct 50-54 strict re-audit", () => {
  beforeAll(async () => {
    await loadBookingCopy("ar");
  });

  it("#50 Arabic singular and dual carry the number, everywhere counts render", () => {
    expect(bookingCount("ar", 1, "bk.results.nights")).toBe("ليلة واحدة");
    expect(bookingCount("ar", 2, "bk.results.nights")).toBe("ليلتان");
    expect(bookingCount("ar", 3, "bk.results.nights")).toContain("ليالٍ");
    expect(bookingCount("ar", 1, "bk.search.rooms")).toBe("غرفة واحدة");
    expect(bookingCount("ar", 2, "bk.search.rooms")).toBe("غرفتان");
    expect(bookingCount("ar", 1, "bk.search.guests")).toBe("ضيف واحد");
    expect(bookingCount("ar", 2, "bk.search.guests")).toBe("ضيفان");
    for (const path of [
      "src/routes/book.confirmation.$ref.tsx",
      "src/components/GuestBookingHistory.tsx",
    ]) {
      const source = read(path);
      expect(source).toContain("bookingCount(lang,");
      expect(source).not.toContain('{bc("bk.results.nights")}');
      expect(source).not.toContain('{bc("bk.search.guests")}');
      expect(source).not.toContain('{bc("bk.search.rooms")}');
    }
  });

  it("#51 checkout form stays hidden behind one account gate, no duplicate warning", () => {
    const checkout = read("src/routes/book.checkout.tsx");
    expect(checkout).toContain("const accountReady = !!user && user.emailVerified");
    expect(checkout).toContain('id="checkout-account-gate"');
    expect(checkout.indexOf("!accountReady ? null")).toBeLessThan(checkout.indexOf("<form"));
    expect(checkout.match(/bk\.account\.body/g)).toHaveLength(1);
    expect(checkout).toContain('bc("bk.account.signIn")');
    expect(checkout).toContain('bc("bk.account.create")');
  });

  it("#52 notification bell has a named label, tooltip and unread badge", () => {
    const bell = read("src/components/admin/AdminNotifications.tsx");
    const label = '`${copy("title")}: ${formatNumber(lang, unread)} ${copy("unread")}`';
    expect(bell).toContain(`aria-label={${label}}`);
    expect(bell).toContain(`title={${label}}`);
    expect(bell).toContain('unread > 99 ? "99+"');
    expect(read("src/lib/admin-notification-copy.ts")).toContain('title: "الإشعارات"');
  });

  it("#53 admin field caps hold in UI, translations and backend, with a described counter", () => {
    expect(read("src/routes/_authenticated/admin.inventory.tsx")).not.toContain("maxLength={60}");
    expect(read("src/routes/_authenticated/admin.inventory.tsx")).toContain("maxLength={300}");
    expect(read("src/routes/_authenticated/admin.rates.tsx")).toContain("maxLength={60}");
    expect(read("src/routes/_authenticated/admin.settings.tsx")).toContain("maxLength={1000}");
    const crud = read("backend/src/routes/admin-crud.ts");
    expect(crud).toContain("localizedMax(60)");
    expect(crud).toContain("localizedMax(300)");
    expect(crud).toContain("localizedMax(1000)");
    const ui = read("src/components/admin/AdminUI.tsx");
    expect(ui).toContain("counterId");
    expect(ui).not.toContain('text-muted-foreground" aria-hidden>');
    const merged = mergeTranslations<Record<string, string>>(
      { ar: "غرفة" },
      { en: "x".repeat(90) },
      ["en"],
      60,
    );
    expect(merged["en"]).toHaveLength(60);
  });

  it("#54 manage page leads with one short line, payment details collapsed above the form", () => {
    const manage = read("src/routes/manage.tsx");
    const short = manage.indexOf('bc("bk.manage.lookupShort")');
    const details = manage.indexOf("<details");
    const form = manage.indexOf("<form");
    expect(short).toBeGreaterThan(-1);
    expect(short).toBeLessThan(form);
    expect(details).toBeLessThan(form);
    expect(manage.indexOf('rc("paymentNote")')).toBeLessThan(form);
    expect(read("src/lib/booking/copy-dicts/ar.ts")).toContain(
      '"bk.manage.lookupShort": "هتحتاج رقم الحجز والإيميل."',
    );
    expect(read("src/lib/booking/copy-dicts/en.ts")).toContain('"bk.manage.lookupShort"');
  });
});

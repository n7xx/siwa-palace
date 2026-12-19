import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import { Calendar } from "@/components/ui/calendar";
import { loadCalendarLocale } from "@/lib/booking/calendar-copy";
import { knownDeepLinkShellPath, recoverKnownAdminDeepLink } from "@/lib/error-page";
import { dict as arBooking, currencyCopy as arCurrency } from "@/lib/booking/copy-dicts/ar";

const read = (path: string) => readFileSync(path, "utf8");

describe("live Staging defect regressions", () => {
  it("keeps booking money in two wrapping columns and never calls a cancelled deposit pending", () => {
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain("grid min-w-0 grid-cols-2");
    expect(page).toContain("min-w-0 break-words text-base font-bold");
    expect(page).toContain('r.status === "cancelled"');
    expect(page).toContain('"bk.status.cancelled"');
    expect(page).toContain("duplicateLabel");
    expect(page).toContain("seen.has(u.id)");
  });

  it("disambiguates duplicate inventory names without repeating occupancy or a dash status", () => {
    const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
    const rooms = read("src/routes/_authenticated/admin.rooms.tsx");
    expect(inventory).toContain("#{c.id.slice(0, 6)}");
    expect(inventory).toContain('<span className="sr-only">{dc("actions")}</span>');
    expect(inventory).not.toContain('{r.active ? o(`rs_${st}`) : "—"}');
    expect(rooms).not.toContain('{r.active ? t("admin.active") : "—"}');
    expect(inventory).toContain('dc("galleryCategoryInactive")');
    expect(rooms).toContain('dc("galleryCategoryInactive")');
  });

  it("removes Offline, CSV and USD wording from Arabic operational labels", () => {
    const tuple = read("src/lib/tuple-copy/ar.ts");
    expect(arBooking["adm.res.export"]).toBe("تصدير جدول");
    expect(arCurrency["choose"]).toBe("دولار أمريكي");
    expect(tuple).not.toContain("حجز Offline");
    expect(tuple).not.toContain("تصدير CSV");
    expect(tuple).not.toContain("(USD");
    expect(read("src/components/admin/CurrencyAccounts.tsx")).toContain('{cc("choose")}');
    expect(read("src/lib/use-price-display.ts")).toContain('lang === "ar" ? "دولار أمريكي"');
  });

  it("labels message subjects and spaces localized availability counts", () => {
    const messages = read("src/routes/_authenticated/admin.messages.tsx");
    expect(messages).toContain('o("messageSubject")');
    expect(messages).toContain('<bdi dir="auto">{m.subject}</bdi>');
    expect(messages).toContain('lang === "ar" ? "رد: "');
    for (const path of ["src/routes/book.index.tsx", "src/routes/book.room.$categoryId.tsx"]) {
      const page = read(path);
      expect(page).toContain("formatNumber(lang, available)");
      expect(page).not.toContain("{available} {bc");
    }
  });

  it("recovers confirmation manage links without masking unknown paths", async () => {
    expect(knownDeepLinkShellPath("/manage")).toBe("/manage");
    expect(knownDeepLinkShellPath("/admin/rates")).toBe("/admin");
    expect(knownDeepLinkShellPath("/nope")).toBeNull();
    const shell = new Response("<html>manage</html>", { status: 200 });
    const recovered = await recoverKnownAdminDeepLink(
      new Response("Not found", { status: 404 }),
      new Request("https://staging.siwapalace.com/manage?ref=SP-ABC123"),
      async (request) => {
        expect(new URL(request.url).pathname).toBe("/manage");
        expect(new URL(request.url).search).toBe("");
        return shell;
      },
    );
    expect(recovered).toBe(shell);
  });
});

describe("Arabic calendar aria labels", () => {
  it("renders translated previous and next month buttons in RTL", async () => {
    const locale = await loadCalendarLocale("ar");
    render(createElement("div", { dir: "rtl" }, createElement(Calendar, { locale, dir: "rtl" })));
    expect(screen.getByRole("button", { name: "اذهب إلى الشهر السابق" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "اذهب إلى الشهر التالي" })).toBeTruthy();
  });
});

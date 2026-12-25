import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { dict as arDict } from "@/lib/booking/copy-dicts/ar";
import { dict as deDict } from "@/lib/booking/copy-dicts/de";
import { dict as enDict } from "@/lib/booking/copy-dicts/en";
import { dict as esDict } from "@/lib/booking/copy-dicts/es";
import { dict as frDict } from "@/lib/booking/copy-dicts/fr";
import { dict as itDict } from "@/lib/booking/copy-dicts/it";
import { dict as ruDict } from "@/lib/booking/copy-dicts/ru";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { copyFor } from "@/lib/site-copy";
import { postSignInPath } from "@/lib/auth-rules";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const dicts = [enDict, arDict, deDict, esDict, frDict, itDict, ruDict];

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct #25-29", () => {
  it("#25 manage page keeps the reply promise collapsed, not above the form", () => {
    const manage = source("src/routes/manage.tsx");
    expect(manage.indexOf("<details")).toBeLessThan(manage.indexOf('rc("paymentNote")'));
    expect(manage.indexOf('rc("paymentNote")')).toBeLessThan(manage.indexOf("<form"));
    expect(enDict["bk.manage.lookup"]).not.toContain("30 minutes");
  });

  it("#26 auth page is one calm backdrop with the card centered, no homepage copy", () => {
    const auth = source("src/routes/auth.index.tsx");
    expect(auth).not.toContain('c("hero.title")');
    expect(auth).not.toContain('c("hero.lead")');
    expect(auth).not.toContain('c("hero.eyebrow")');
    expect(auth).toContain("items-center justify-center");
    expect(auth).toContain("guest-auth-panel mx-auto");
  });

  it("#27 USD note explains currency, charging and the hotel balance in all 7 languages", () => {
    for (const dict of dicts) {
      const note = dict["common.money.devNote"] ?? "";
      expect(note).toMatch(/USD|دولار/);
      expect(note).toContain("Tab");
      expect(note.length).toBeGreaterThan(120);
    }
    expect(source("src/routes/book.index.tsx")).toContain('bc("common.money.devNote")');
  });

  it("#28 Rooms naming is one name in nav, footer keys, page title and heading", () => {
    for (const key of ["nav.stay", "stay.title", "stay.roomsTitle"] as const) {
      expect(copyFor("en", key)).toBe("Rooms");
      expect(copyFor("ar", key)).toBe("الغرف");
    }
    expect(source("src/routes/rooms.index.tsx")).toContain(
      '"Siwa Palace Rooms & Prices | Siwa Oasis"',
    );
    expect(source("src/components/SiteChrome.tsx")).toContain('{ to: "/rooms", key: "nav.stay" }');
  });

  it("#29 one primary Google method, then or-with-email; live session leaves the form", () => {
    const form = source("src/components/AuthForm.tsx");
    expect(form.indexOf('social("google")')).toBeLessThan(form.indexOf('ac("or")'));
    expect(form.indexOf('ac("or")')).toBeLessThan(form.indexOf('id="auth-email"'));
    expect(form).not.toContain("Staging Dashboard");
    const auth = source("src/routes/auth.index.tsx");
    expect(auth).toContain("postSignInPath(next, role.isStaff)");
    expect(auth).not.toContain("Apple or email");
    expect(postSignInPath("/account", true)).toBe("/account");
    expect(postSignInPath(undefined, true)).toBe("/admin");
    expect(postSignInPath("/book/checkout?x=1", false)).toBe("/book/checkout?x=1");
  });
});

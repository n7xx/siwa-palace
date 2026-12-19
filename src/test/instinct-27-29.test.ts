import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { copyFor } from "@/lib/site-copy";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct 27-29 strict verification", () => {
  it("#27 explains USD, Tab and hotel balance before the room results", () => {
    const book = source("src/routes/book.index.tsx");
    const note = book.indexOf('bc("common.money.devNote")');
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(book.indexOf("{!ready ? ("));
    const en = source("src/lib/booking/copy-dicts/en.ts");
    expect(en).toContain("All prices and payments are in USD only");
    expect(en).toContain("No card is charged on this website");
    expect(en).toContain("hotel sends a Tab payment link");
    expect(en).toContain("remains to pay at the hotel");
    const ar = source("src/lib/booking/copy-dicts/ar.ts");
    expect(ar).toContain("بالدولار الأمريكي فقط");
    expect(ar).toContain("رابط دفع Tab");
    expect(ar).toContain("يتدفع في الفندق");
  });

  it("#28 uses Rooms and الغرف in nav, footer, mobile nav and page title", () => {
    for (const key of ["nav.stay", "stay.title", "stay.roomsTitle", "home.stayEyebrow"] as const) {
      expect(copyFor("en", key)).toBe("Rooms");
      expect(copyFor("ar", key)).toBe("الغرف");
    }
    const chrome = source("src/components/SiteChrome.tsx");
    expect(chrome).toContain('{ to: "/rooms", key: "nav.stay" }');
    expect(chrome).toContain('{ to: "/rooms", key: "nav.stay", icon: BedDouble }');
    expect(chrome).not.toContain("Rooms & beds");
    const rooms = source("src/routes/rooms.index.tsx");
    expect(rooms).toContain('"Rooms — Siwa Palace, Siwa Oasis"');
    expect(rooms).toContain('title={l("rooms")}');
  });

  it("#29 shows Google first and reveals email only on explicit choice", () => {
    const form = source("src/components/AuthForm.tsx");
    expect(form).toContain('useState(initialMode !== "signin")');
    expect(form).toContain('aria-controls="auth-email-form"');
    expect(form).toContain("onClick={() => setEmailOpen(true)}");
    expect(form).toContain('{(emailOpen || mode === "forgot") && (');
    expect(form.indexOf('social("google")')).toBeLessThan(
      form.indexOf('aria-controls="auth-email-form"'),
    );
    expect(form).not.toContain("Staging Dashboard");
    expect(form).not.toContain('ac("guest")');
  });

  it("#29 does not flash the form while a live session is being redirected", () => {
    const auth = source("src/routes/auth.index.tsx");
    expect(auth).toContain("const checkingSession =");
    expect(auth).toContain("role.loading || user.emailVerified || role.isStaff");
    expect(auth).toContain("checkingSession ? (");
    expect(auth).toContain("postSignInPath(next, role.isStaff)");
  });
});

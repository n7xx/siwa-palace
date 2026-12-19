import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("deposit subtitle, notifications panel and audit filters", () => {
  it("translates the room deposit subtitle in all seven base languages", () => {
    for (const lang of ["en", "ar", "de", "es", "fr", "it", "ru"]) {
      const dict = read(`../lib/booking/copy-dicts/${lang}.ts`);
      expect(dict).toContain('"adm.rates.roomDepositHint"');
    }
    const rates = read("../routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain('bc("adm.rates.roomDepositHint")');
    expect(rates).not.toContain("Set one deposit percentage for each room");
  });

  it("closes the notifications panel on Escape, outside click and navigation", () => {
    const panel = read("../components/admin/AdminNotifications.tsx");
    expect(panel).toContain('event.key === "Escape"');
    expect(panel).toContain('document.addEventListener("pointerdown"');
    expect(panel).toContain("rootRef.current?.contains(target)");
    expect(panel).toContain("panelRef.current?.contains(target)");
    expect(panel).toContain("useRouterState");
    expect(panel).toContain("}, [pathname]);");
  });

  it("deduplicates audit filter facets case-insensitively", () => {
    const contracts = read("../lib/api/contracts.ts");
    expect(contracts).toContain("value.toLowerCase()");
    const backend = read("../../backend/src/routes/admin-crud.ts");
    expect(backend).toContain("SELECT DISTINCT lower(trim(action))");
    // Username team accounts facet by @username, never the .invalid email.
    expect(backend).toContain(
      "lower(trim(coalesce(CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END, a.actor_id)))",
    );
    const audit = read("../../backend/src/audit-logs.ts");
    expect(audit).toContain("lower(trim(a.action))=?");
  });
});

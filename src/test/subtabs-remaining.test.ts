import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
const settings = read("src/routes/_authenticated/admin.settings.tsx");
const messages = read("src/routes/_authenticated/admin.messages.tsx");
const support = read("src/routes/_authenticated/admin.support.tsx");
const reservations = read("src/routes/_authenticated/admin.reservations.tsx");
const deposits = read("src/routes/_authenticated/admin.deposits.tsx");
const audit = read("src/routes/_authenticated/admin.audit.tsx");
const css = read("src/admin.css");

describe("remaining dashboard sub-tabs", () => {
  it("splits closures into current closures and availability calendar", () => {
    expect(inventory).toContain('useSubTab<"current" | "calendar">("current")');
    expect(inventory).toContain('hidden={closuresTab !== "current"}');
    expect(inventory).toContain('hidden={closuresTab !== "calendar"}');
    expect(inventory).toContain("الإغلاقات الحالية");
    expect(inventory).toContain("تقويم التوفر");
  });

  it("links integrations from settings navigation", () => {
    expect(settings).toContain('href="/admin/integrations"');
    expect(settings).toContain('t("admin.integrations")');
  });

  it("unifies messages and support with inbox tabs", () => {
    expect(messages).toContain('<InboxTabs active="messages" />');
    expect(support).toContain('<InboxTabs active="support" />');
  });

  it("adds deposits as a reservations sub-tab, embedded without its hero", () => {
    expect(reservations).toContain('"calendar" | "details" | "deposits"');
    expect(reservations).toContain("<DepositsPage embedded />");
    expect(deposits).toContain("export function DepositsPage({ embedded = false }");
    expect(deposits).toContain("{!embedded && (");
  });

  it("keeps audit filters from covering events while scrolling", () => {
    expect(audit).toContain("premium-toolbar audit-toolbar");
    expect(css).toContain(".audit-toolbar");
    expect(css).toContain("position: static !important");
  });
});

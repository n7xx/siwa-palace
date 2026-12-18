import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
describe("dashboard realtime audit guards", () => {
  it("routes admin resources to admin stream and watchdog/revoked", () => {
    const s = read("src/lib/backend/realtime.ts");
    for (const r of [
      "email_outbox",
      "notification_settings",
      "user_roles",
      "invitations",
      "storage_objects",
    ])
      expect(s).toContain(`"${r}"`);
    expect(s).toContain("35_000");
    expect(s).toContain("siwa:identity-revoked");
    expect(s).toContain("fire();");
  });
  it("subscribes dashboard orphan queries", () => {
    const s = read("src/routes/_authenticated/admin.tsx");
    for (const q of ["admin-users", "team", "notification-settings", "admin-storage-sign"])
      expect(s).toContain(q);
  });
  it("gallery patch keeps one media source", () => {
    const s = read("backend/src/routes/admin-crud.ts");
    expect(s).toContain("sent.storageObjectId !== undefined");
    expect(s).toContain("merged.storageObjectId === null");
  });
  it("migration emits email and audit events", () => {
    const s = read("backend/migrations/0014_dashboard_realtime.sql");
    expect(s).toContain("email_outbox_domain_event");
    expect(s).toContain("audit_events_domain_event");
  });
});

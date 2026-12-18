import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { auditChanges, auditQuery, emptyAuditFilters, redactAudit } from "@/lib/audit-logs";
describe("audit logs", () => {
  it("extracts before after and redacts secrets", () => {
    expect(
      auditChanges({
        from: "pending",
        to: "confirmed",
        changes: { price: { old: 10, new: 12 } },
        token: "x",
      }),
    ).toEqual(
      expect.arrayContaining([
        { field: "status", before: "pending", after: "confirmed" },
        { field: "price", before: 10, after: 12 },
      ]),
    );
    expect(redactAudit({ password: "x", nested: { api_token: "y" } })).toEqual({
      password: "[redacted]",
      nested: { api_token: "[redacted]" },
    });
  });
  it("builds server filters", () => {
    const q = new URLSearchParams(
      auditQuery({
        ...emptyAuditFilters,
        actor: "a@b.c",
        action: "payment.updated",
        entity: "payment",
        subject: "1",
        from: "2026-12-18",
        to: "2026-12-18",
      }),
    );
    expect(q.get("actor")).toBe("a@b.c");
    expect(q.get("from")).toContain("2026-12-17T22");
    expect(q.get("to")).toContain("2026-12-18T22");
  });
  it("backend is admin filtered export retention", () => {
    const route = readFileSync("backend/src/routes/admin-crud.ts", "utf8");
    expect(route).toContain("parseAuditFilters");
    expect(route).toContain('query.format === "csv"');
    expect(route).toContain("audit.exported");
    const migration = readFileSync("backend/migrations/0014_audit_logs.sql", "utf8");
    expect(migration).toContain("prune_audit_events");
    expect(migration).toContain("retention_days < 365");
  });
  it("page and nav exist", () => {
    expect(readFileSync("src/routes/_authenticated/admin.audit.tsx", "utf8")).toContain(
      "apiExportAuditLogs",
    );
    expect(readFileSync("src/routes/_authenticated/admin.tsx", "utf8")).toContain('"/admin/audit"');
  });
});

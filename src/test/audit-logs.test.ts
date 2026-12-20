import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  auditChanges,
  auditDetailLines,
  auditQuery,
  emptyAuditFilters,
  formatAuditValue,
  plainAuditAction,
  plainAuditEntity,
  redactAudit,
} from "@/lib/audit-logs";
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
  it("details are plain Egyptian Arabic lines, never JSON or raw codes", () => {
    const lines = auditDetailLines(
      {
        reference: "SP-ABC123",
        sourceChannel: "booking_com",
        status: "pending",
        initialPaidMinor: 57250,
        balanceMinor: 171750,
        confirmed: false,
        changes: { status: { old: "awaiting_payment", new: "confirmed" } },
        allocations: [{ reservationId: "res-1", amountMinor: 10000 }],
        token: "secret-value",
        holdId: null,
      },
      "ar",
    );
    const text = lines.map((line) => `${line.label}: ${line.value}`).join("\n");
    expect(text).toContain("قناة الحجز: Booking.com");
    expect(text).toContain("الحالة: قيد الانتظار");
    expect(text).toContain("الباقي المستحق:");
    expect(text).toContain("الحالة قبل التغيير: مستني الدفع");
    expect(text).toContain("الحالة بعد التغيير: مؤكد");
    expect(text).toContain("الحجز اتأكد: لأ");
    expect(text).toContain("مخفي لحماية الخصوصية");
    expect(text).toContain("معرف الحجز المؤقت: مش متسجل");
    expect(text).not.toContain("secret-value");
    expect(text).not.toMatch(/[{}[\]"]/);
    expect(text).not.toContain("booking_com");
    expect(text).not.toContain("balanceMinor");
    expect(plainAuditAction("reservation.status_changed", "ar")).toBe("حالة الحجز اتغيرت");
    expect(plainAuditEntity("reservation", "ar")).toBe("حجز");
    expect(formatAuditValue({ status: "confirmed" }, "ar")).toBe("الحالة: مؤكد");
    expect(auditDetailLines({}, "ar")).toEqual([
      { label: "التفاصيل", value: "مفيش تفاصيل إضافية متسجلة." },
    ]);
    const page = readFileSync("src/routes/_authenticated/admin.audit.tsx", "utf8");
    expect(page).not.toContain("JSON.stringify");
    expect(page).toContain("auditDetailLines(row.detail, lang)");
  });
  it("shows clear Cairo date and time in the detailed audit entry", () => {
    const page = readFileSync("src/routes/_authenticated/admin.audit.tsx", "utf8");
    expect(page).toContain('dc("auditWhen")');
    expect(page).toContain('dateStyle: "full"');
    expect(page).toContain('timeStyle: "medium"');
    expect(page).toContain('timeZone: "Africa/Cairo"');
    expect(page).toContain("dateTime={row.createdAt}");
    expect(readFileSync("src/lib/tuple-copy/ar.ts", "utf8")).toContain(
      "التاريخ والوقت (بتوقيت القاهرة)",
    );
  });
  it("page and nav exist", () => {
    expect(readFileSync("src/routes/_authenticated/admin.audit.tsx", "utf8")).toContain(
      "apiExportAuditLogs",
    );
    expect(readFileSync("src/routes/_authenticated/admin.tsx", "utf8")).toContain('"/admin/audit"');
  });
});

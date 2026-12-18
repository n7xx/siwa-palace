export interface AuditLogRow {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  action: string;
  entity: string;
  subjectId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}
export interface AuditLogFilters {
  q: string;
  actor: string;
  action: string;
  entity: string;
  subject: string;
  from: string;
  to: string;
}
export const emptyAuditFilters: AuditLogFilters = {
  q: "",
  actor: "",
  action: "",
  entity: "",
  subject: "",
  from: "",
  to: "",
};
export function auditQuery(f: AuditLogFilters, limit = 50, offset = 0, format?: string) {
  const p = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  for (const [k, v] of Object.entries(f)) {
    if (!v) continue;
    p.set(
      k,
      k === "from"
        ? new Date(`${v}T00:00:00+02:00`).toISOString()
        : k === "to"
          ? new Date(new Date(`${v}T00:00:00+02:00`).getTime() + 86400000).toISOString()
          : v,
    );
  }
  if (format) p.set("format", format);
  return p.toString();
}
const sensitive = /(password|token|secret|credential|authorization|cookie)/i;
export function redactAudit(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAudit);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        sensitive.test(k) ? "[redacted]" : redactAudit(v),
      ]),
    );
  return value;
}
export interface AuditChange {
  field: string;
  before: unknown;
  after: unknown;
}
export function auditChanges(detail: Record<string, unknown>): AuditChange[] {
  const out: AuditChange[] = [];
  const pairs: [string, string][] = [
    ["before", "after"],
    ["old", "new"],
    ["previous", "current"],
    ["from", "to"],
  ];
  for (const [b, a] of pairs) {
    if (b in detail || a in detail)
      out.push({
        field: b === "from" ? "status" : b,
        before: redactAudit(detail[b]),
        after: redactAudit(detail[a]),
      });
  }
  const changes = detail["changes"];
  if (changes && typeof changes === "object" && !Array.isArray(changes)) {
    for (const [field, v] of Object.entries(changes as Record<string, unknown>)) {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const r = v as Record<string, unknown>;
        out.push({
          field,
          before: redactAudit(r["before"] ?? r["old"] ?? r["from"]),
          after: redactAudit(r["after"] ?? r["new"] ?? r["to"]),
        });
      }
    }
  }
  for (const [k, v] of Object.entries(detail)) {
    const m = k.match(/^(.+)_(before|old|previous|from)$/);
    if (m) {
      const suffix =
        m[2] === "before"
          ? "after"
          : m[2] === "old"
            ? "new"
            : m[2] === "previous"
              ? "current"
              : "to";
      const ak = `${m[1]}_${suffix}`;
      if (ak in detail)
        out.push({ field: m[1] ?? "", before: redactAudit(v), after: redactAudit(detail[ak]) });
    }
  }
  return out;
}
export function formatAuditValue(v: unknown) {
  if (v == null) return "—";
  if (typeof v === "object") return JSON.stringify(redactAudit(v));
  return String(v);
}

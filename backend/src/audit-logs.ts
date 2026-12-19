export interface AuditFilters {
  q?: string | undefined;
  actor?: string | undefined;
  action?: string | undefined;
  entity?: string | undefined;
  subject?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}
const clean = (v: unknown, max = 200) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
export function parseAuditFilters(query: Record<string, unknown> = {}): AuditFilters {
  const date = (v: unknown) => {
    const s = clean(v, 40);
    return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined;
  };
  return {
    q: clean(query.q),
    actor: clean(query.actor, 320),
    action: clean(query.action, 160),
    entity: clean(query.entity, 80),
    subject: clean(query.subject, 200),
    from: date(query.from),
    to: date(query.to),
  };
}
export function auditWhere(f: AuditFilters) {
  const clauses: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    clauses.push(sql.replace("?", `$${values.length}`));
  };
  if (f.actor) {
    values.push(f.actor, `%${f.actor}%`);
    clauses.push(
      `(a.actor_id=$${values.length - 1} OR (CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END) ILIKE $${values.length})`,
    );
  }
  if (f.action) add("lower(trim(a.action))=?", f.action.trim().toLowerCase());
  if (f.entity) add("lower(trim(split_part(a.action,'.',1)))=?", f.entity.trim().toLowerCase());
  if (f.subject) add("a.subject_id=?", f.subject);
  if (f.from) add("a.created_at>=?", f.from);
  if (f.to) add("a.created_at<?", f.to);
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, "\\$&")}%`;
    values.push(like);
    const n = values.length;
    clauses.push(
      `(a.action ILIKE $${n} ESCAPE '\\' OR coalesce(a.actor_id,'') ILIKE $${n} ESCAPE '\\' OR coalesce(CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END,'') ILIKE $${n} ESCAPE '\\' OR coalesce(a.subject_id,'') ILIKE $${n} ESCAPE '\\' OR a.detail::text ILIKE $${n} ESCAPE '\\')`,
    );
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", values };
}
export const AUDIT_RETENTION_DAYS = 2555;
export function csvCell(value: unknown) {
  let s = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^\s*[=+\-@|%\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export function auditCsv(rows: Record<string, unknown>[]) {
  const cols = [
    "id",
    "created_at",
    "actor_id",
    "actor_email",
    "action",
    "entity",
    "subject_id",
    "detail",
  ];
  return (
    [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n") +
    "\r\n"
  );
}

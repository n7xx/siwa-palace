import { test } from "node:test";
import assert from "node:assert/strict";
import { auditCsv, auditWhere, parseAuditFilters } from "../src/audit-logs.js";
test("audit filters and csv formula safety", () => {
  const f = parseAuditFilters({
    q: "100%",
    actor: "a@b.c",
    action: "payment.updated",
    entity: "payment",
    subject: "x",
    from: "2026-12-18",
    to: "2026-12-19",
  });
  const w = auditWhere(f);
  assert.match(w.sql, /actor_id/);
  assert.match(w.sql, /split_part/);
  assert.equal(w.values.length, 8);
  assert.match(auditCsv([{ id: "1", action: "=cmd", detail: { a: 1 } }]), /'=cmd/);
});

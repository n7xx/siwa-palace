import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, ScrollText } from "lucide-react";
import { AdminDataGate, btnOutline, btnPrimary, inputCls } from "@/components/admin/AdminUI";
import { activityLabel, useDashboardCopy } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { formatDateTime, formatNumber } from "@/lib/locales";
import { apiAuditLogs, apiExportAuditLogs } from "@/lib/api/contracts";
import {
  auditChanges,
  emptyAuditFilters,
  formatAuditValue,
  redactAudit,
  type AuditLogFilters,
} from "@/lib/audit-logs";

export const Route = createFileRoute("/_authenticated/admin/audit")({ component: AuditPage });
const PAGE = 50;
function AuditPage() {
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const [draft, setDraft] = useState<AuditLogFilters>(emptyAuditFilters);
  const [filters, setFilters] = useState<AuditLogFilters>(emptyAuditFilters);
  const [offset, setOffset] = useState(0);
  const [exporting, setExporting] = useState(false);
  const q = useQuery({
    queryKey: ["audit-logs", filters, offset],
    queryFn: () => apiAuditLogs(filters, PAGE, offset),
  });
  const apply = () => {
    setOffset(0);
    setFilters(draft);
  };
  const clear = () => {
    setDraft(emptyAuditFilters);
    setFilters(emptyAuditFilters);
    setOffset(0);
  };
  const download = async () => {
    setExporting(true);
    try {
      const blob = await apiExportAuditLogs(filters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "siwa-palace-audit-logs.csv";
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };
  const field = (key: keyof AuditLogFilters, label: string, type = "text") => (
    <label className="text-xs font-medium text-muted-foreground">
      {label}
      <input
        type={type}
        className={`${inputCls} mt-1`}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </label>
  );
  const select = (key: "actor" | "action" | "entity", label: string, values: string[]) => (
    <label className="text-xs font-medium text-muted-foreground">
      {label}
      <select
        className={`${inputCls} mt-1`}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      >
        <option value="">{dc("auditAll")}</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {key === "action" ? activityLabel(dc, v) : v}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-3xl font-semibold">
            <ScrollText />
            {dc("auditLogs")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{dc("auditLogsHint")}</p>
        </div>
        <button className={btnPrimary} disabled={exporting} onClick={() => void download()}>
          <Download size={16} />
          {dc("auditExport")}
        </button>
      </div>
      {q.data && (
        <p className="mt-4 rounded-md border border-border bg-card p-4 text-sm">
          <strong>{dc("auditRetention")}:</strong>{" "}
          {dc("auditRetentionHint").replace("{days}", formatNumber(lang, q.data.retention.days))}
        </p>
      )}
      <form
        className="mt-5 grid gap-3 rounded-md border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <label className="text-xs font-medium text-muted-foreground sm:col-span-2">
          {dc("auditSearch")}
          <input
            className={`${inputCls} mt-1`}
            value={draft.q}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
          />
        </label>
        {select("actor", dc("auditActor"), q.data?.facets.actors ?? [])}
        {select("action", dc("auditAction"), q.data?.facets.actions ?? [])}
        {select("entity", dc("auditEntity"), q.data?.facets.entities ?? [])}
        {field("subject", dc("auditSubject"))}
        {field("from", dc("auditFrom"), "date")}
        {field("to", dc("auditTo"), "date")}
        <div className="flex items-end gap-2">
          <button className={btnPrimary} type="submit">
            {dc("auditSearch")}
          </button>
          <button className={btnOutline} type="button" onClick={clear}>
            {dc("auditClear")}
          </button>
        </div>
      </form>
      {q.isLoading && <AdminDataGate state="loading" />}
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} />}
      {q.data && (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            {formatNumber(lang, q.data.total)} {dc("auditResults")}
          </p>
          <div className="mt-3 overflow-x-auto rounded-md border border-border bg-card">
            <table className="w-full min-w-[900px] text-start text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="p-3 text-start">{dc("auditWhen")}</th>
                  <th className="p-3 text-start">{dc("auditActor")}</th>
                  <th className="p-3 text-start">{dc("auditAction")}</th>
                  <th className="p-3 text-start">{dc("auditEntity")}</th>
                  <th className="p-3 text-start">{dc("auditChange")}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((row) => {
                  const changes = auditChanges(row.detail);
                  return (
                    <tr key={row.id} className="border-b border-border align-top last:border-0">
                      <td className="whitespace-nowrap p-3">
                        {formatDateTime(lang, row.createdAt, { timeZone: "Africa/Cairo" })}
                        <div className="text-xs text-muted-foreground">#{row.id}</div>
                      </td>
                      <td className="p-3">
                        <div>{row.actorName || row.actorEmail || row.actorId || "—"}</div>
                        {row.actorEmail && (
                          <div className="text-xs text-muted-foreground" dir="ltr">
                            {row.actorEmail}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        {activityLabel(dc, row.action)}
                        <div className="text-xs text-muted-foreground" dir="ltr">
                          {row.action}
                        </div>
                      </td>
                      <td className="p-3">
                        {row.entity}
                        <div className="max-w-48 break-all text-xs text-muted-foreground" dir="ltr">
                          {row.subjectId || "—"}
                        </div>
                      </td>
                      <td className="p-3">
                        {changes.length ? (
                          changes.map((c, i) => (
                            <div key={i} className="mb-2">
                              <strong>{c.field}</strong>
                              <div className="grid gap-1 text-xs sm:grid-cols-2">
                                <span className="rounded bg-muted p-2">
                                  <b>{dc("auditBefore")}:</b> {formatAuditValue(c.before)}
                                </span>
                                <span className="rounded bg-muted p-2">
                                  <b>{dc("auditAfter")}:</b> {formatAuditValue(c.after)}
                                </span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <details>
                            <summary className="cursor-pointer">{dc("auditDetails")}</summary>
                            <pre
                              className="mt-2 max-w-md whitespace-pre-wrap break-all text-xs"
                              dir="ltr"
                            >
                              {JSON.stringify(redactAudit(row.detail), null, 2)}
                            </pre>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {q.data.items.length === 0 && (
              <p className="p-6 text-center text-sm text-muted-foreground">
                {dc("auditNoResults")}
              </p>
            )}
          </div>
          <div className="mt-4 flex justify-between">
            <button
              className={btnOutline}
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              {dc("auditPrevious")}
            </button>
            <button
              className={btnOutline}
              disabled={offset + PAGE >= q.data.total}
              onClick={() => setOffset(offset + PAGE)}
            >
              {dc("auditNext")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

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
  auditDetailLines,
  emptyAuditFilters,
  plainAuditAction,
  plainAuditEntity,
  type AuditLogFilters,
} from "@/lib/audit-logs";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";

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
            {key === "action"
              ? lang === "ar" || lang === "en"
                ? plainAuditAction(v, lang)
                : activityLabel(dc, v)
              : key === "entity"
                ? plainAuditEntity(v, lang)
                : v}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="premium-page max-w-7xl">
      <div className="premium-hero flex flex-wrap items-end justify-between gap-5">
        <div>
          <span className="premium-eyebrow">{dc("workspace")}</span>
          <h1 className="mt-4 flex items-center gap-3 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            <ScrollText />
            {dc("auditLogs")}
          </h1>
          <p className="mt-3 max-w-2xl text-sm font-semibold leading-7 text-muted-foreground">
            {dc("auditLogsHint")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AdminExportButtons
            section="audit"
            title={dc("auditLogs")}
            filename="siwa-palace-audit-logs"
            sheets={async (range) => {
              const exportFilters = {
                ...filters,
                from: range.from || filters.from,
                to: range.to || filters.to,
              };
              const rows = [];
              for (let pageOffset = 0; pageOffset < 5000; pageOffset += 100) {
                const page = await apiAuditLogs(exportFilters, 100, pageOffset);
                rows.push(...page.items);
                if (rows.length >= page.total || page.items.length < 100) break;
              }
              return [
                {
                  name: dc("auditLogs"),
                  columns:
                    lang === "ar"
                      ? [
                          "التاريخ والوقت",
                          "المنفذ",
                          "الإيميل",
                          "الإجراء",
                          "الكيان",
                          "المعرف",
                          "التفاصيل",
                        ]
                      : [
                          "Date and time",
                          "Actor",
                          "Email",
                          "Action",
                          "Entity",
                          "Subject",
                          "Details",
                        ],
                  rows: rows.map((row) => [
                    formatDateTime(lang, row.createdAt, {
                      dateStyle: "full",
                      timeStyle: "medium",
                      timeZone: "Africa/Cairo",
                    }),
                    row.actorName || row.actorEmail || row.actorId || "",
                    row.actorEmail || "",
                    lang === "ar" || lang === "en"
                      ? plainAuditAction(row.action, lang)
                      : activityLabel(dc, row.action),
                    plainAuditEntity(row.entity, lang),
                    row.subjectId || "",
                    auditDetailLines(row.detail, lang)
                      .map((line) => `${line.label}: ${line.value}`)
                      .join("; "),
                  ]),
                },
              ];
            }}
          />
          <button className={btnPrimary} disabled={exporting} onClick={() => void download()}>
            <Download size={16} />
            CSV
          </button>
        </div>
      </div>
      <section className="premium-kpis" aria-label={dc("auditLogs")}>
        {[
          [dc("auditResults"), q.data?.total ?? 0],
          [dc("auditActor"), q.data?.facets.actors.length ?? 0],
          [dc("auditAction"), q.data?.facets.actions.length ?? 0],
          [dc("auditEntity"), q.data?.facets.entities.length ?? 0],
        ].map(([label, value]) => (
          <article key={String(label)} className="premium-kpi">
            <p className="premium-kpi-label">{label}</p>
            <p className="premium-kpi-value">{formatNumber(lang, Number(value))}</p>
            <p className="premium-kpi-hint">{dc("auditWhen")}</p>
          </article>
        ))}
      </section>
      {q.data && (
        <p className="premium-panel p-5 text-sm font-semibold leading-7">
          <strong>{dc("auditRetention")}:</strong>{" "}
          {dc("auditRetentionHint").replace("{days}", formatNumber(lang, q.data.retention.days))}
        </p>
      )}
      <form
        className="premium-toolbar audit-toolbar grid sm:grid-cols-2 lg:grid-cols-4"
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
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} error={q.error} />}
      {q.data && (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            {formatNumber(lang, q.data.total)} {dc("auditResults")}
          </p>
          <div className="audit-timeline mt-5">
            {q.data.items.map((row) => {
              const lines = auditDetailLines(row.detail, lang);
              const actor =
                row.actorName ||
                row.actorEmail ||
                (row.actorId === "maintenance-worker"
                  ? lang === "ar"
                    ? "النظام"
                    : "System"
                  : row.actorId
                    ? lang === "ar"
                      ? "مستخدم مسجل"
                      : "Signed-in user"
                    : lang === "ar"
                      ? "النظام"
                      : "System");
              return (
                <details key={row.id} className="audit-event premium-panel p-5 sm:p-6">
                  <summary className="flex cursor-pointer flex-wrap items-start justify-between gap-2">
                    <h2 className="text-base font-semibold leading-7">
                      {lang === "ar" || lang === "en"
                        ? plainAuditAction(row.action, lang)
                        : activityLabel(dc, row.action)}
                    </h2>
                    <time
                      className="max-w-full break-words text-sm tabular-nums text-muted-foreground"
                      dateTime={row.createdAt}
                    >
                      <span className="font-medium">{dc("auditWhen")}:</span>{" "}
                      <bdi>
                        {formatDateTime(lang, row.createdAt, {
                          dateStyle: "medium",
                          timeStyle: "medium",
                          timeZone: "Africa/Cairo",
                        })}
                      </bdi>
                    </time>
                  </summary>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                    <div className="rounded-xl bg-muted/40 p-3">
                      <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                        {dc("auditActor")}
                      </dt>
                      <dd className="mt-1 font-medium">
                        <bdi>{actor}</bdi>
                        {row.actorEmail && row.actorName && (
                          <span
                            className="block text-xs font-normal text-muted-foreground"
                            dir="ltr"
                          >
                            {row.actorEmail}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-muted/40 p-3">
                      <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                        {dc("auditEntity")}
                      </dt>
                      <dd className="mt-1 font-medium">{plainAuditEntity(row.entity, lang)}</dd>
                    </div>
                    <div className="rounded-xl bg-muted/40 p-3">
                      <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                        {dc("auditSubject")}
                      </dt>
                      <dd className="mt-1 break-all font-medium" dir="ltr">
                        {row.subjectId || "—"}
                      </dd>
                    </div>
                  </dl>
                  <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {dc("auditDetails")}
                  </h3>
                  <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm leading-6 sm:grid-cols-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-border/60 pb-2">
                      <dt className="text-muted-foreground">{dc("auditWhen")}</dt>
                      <dd className="max-w-full break-words text-end font-medium tabular-nums">
                        <time dateTime={row.createdAt}>
                          <bdi>
                            {formatDateTime(lang, row.createdAt, {
                              dateStyle: "full",
                              timeStyle: "medium",
                              timeZone: "Africa/Cairo",
                            })}
                          </bdi>
                        </time>
                      </dd>
                    </div>
                    {lines.map((line, index) => (
                      <div
                        key={`${line.label}-${index}`}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-border/60 pb-2"
                      >
                        <dt className="text-muted-foreground">{line.label}</dt>
                        <dd className="max-w-full break-words text-end font-medium">
                          <bdi>{line.value}</bdi>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              );
            })}
            {q.data.items.length === 0 && (
              <p className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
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

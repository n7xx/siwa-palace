import { useState } from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useStaffRole } from "@/lib/backend/roles";
import { apiJson } from "@/lib/api/client";
import {
  downloadXlsx,
  printPdfReport,
  type ExportRange,
  type ExportSheet,
} from "@/lib/admin-export";
import { btnOutline, inputCls } from "@/components/admin/AdminUI";

const copy = {
  ar: {
    export: "تصدير",
    from: "من تاريخ",
    to: "إلى تاريخ",
    excel: "Excel",
    pdf: "PDF",
    busy: "جار التصدير…",
    failed: "التصدير فشل، حاول تاني.",
  },
  en: {
    export: "Export",
    from: "From",
    to: "To",
    excel: "Excel",
    pdf: "PDF",
    busy: "Exporting…",
    failed: "Export failed. Try again.",
  },
  fr: {
    export: "Exporter",
    from: "Du",
    to: "Au",
    excel: "Excel",
    pdf: "PDF",
    busy: "Export…",
    failed: "Échec de l’export.",
  },
  de: {
    export: "Exportieren",
    from: "Von",
    to: "Bis",
    excel: "Excel",
    pdf: "PDF",
    busy: "Export…",
    failed: "Export fehlgeschlagen.",
  },
  it: {
    export: "Esporta",
    from: "Dal",
    to: "Al",
    excel: "Excel",
    pdf: "PDF",
    busy: "Esportazione…",
    failed: "Esportazione non riuscita.",
  },
  es: {
    export: "Exportar",
    from: "Desde",
    to: "Hasta",
    excel: "Excel",
    pdf: "PDF",
    busy: "Exportando…",
    failed: "La exportación falló.",
  },
  ru: {
    export: "Экспорт",
    from: "С",
    to: "По",
    excel: "Excel",
    pdf: "PDF",
    busy: "Экспорт…",
    failed: "Ошибка экспорта.",
  },
} as const;

export function AdminExportButtons({
  section,
  title,
  filename,
  sheets,
  dateRange = true,
}: {
  section: string;
  title: string;
  filename: string;
  sheets: ExportSheet[] | ((range: ExportRange) => ExportSheet[] | Promise<ExportSheet[]>);
  dateRange?: boolean;
}) {
  const { lang } = useI18n();
  const { canWrite } = useStaffRole();
  const [range, setRange] = useState<ExportRange>({ from: "", to: "" });
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);
  const [error, setError] = useState("");
  const c = copy[lang as keyof typeof copy] ?? copy.en;
  if (!canWrite) return null;

  const run = async (format: "xlsx" | "pdf") => {
    if (busy) return;
    setBusy(format);
    setError("");
    try {
      const resolved = typeof sheets === "function" ? await sheets(range) : sheets;
      const rows = resolved.reduce((sum, sheet) => sum + sheet.rows.length, 0);
      await apiJson("/admin/exports/audit", {
        method: "POST",
        json: { section, format, rows, from: range.from || null, to: range.to || null },
      });
      if (format === "xlsx") downloadXlsx(filename, resolved);
      else printPdfReport(title, resolved, lang, range);
    } catch {
      setError(c.failed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <details className="group relative">
      <summary
        className={`${btnOutline} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
      >
        <Download size={16} /> {c.export}
      </summary>
      <div className="absolute end-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-3 shadow-xl">
        {dateRange && (
          <div className="mb-3 grid grid-cols-2 gap-2">
            <label className="text-xs font-medium text-muted-foreground">
              {c.from}
              <input
                type="date"
                className={`${inputCls} mt-1`}
                value={range.from}
                max={range.to || undefined}
                onChange={(event) => setRange({ ...range, from: event.target.value })}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              {c.to}
              <input
                type="date"
                className={`${inputCls} mt-1`}
                value={range.to}
                min={range.from || undefined}
                onChange={(event) => setRange({ ...range, to: event.target.value })}
              />
            </label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={btnOutline}
            disabled={!!busy}
            onClick={() => void run("xlsx")}
          >
            <FileSpreadsheet size={16} /> {busy === "xlsx" ? c.busy : c.excel}
          </button>
          <button
            type="button"
            className={btnOutline}
            disabled={!!busy}
            onClick={() => void run("pdf")}
          >
            <FileText size={16} /> {busy === "pdf" ? c.busy : c.pdf}
          </button>
        </div>
        {error && (
          <p className="mt-2 text-xs font-medium text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}

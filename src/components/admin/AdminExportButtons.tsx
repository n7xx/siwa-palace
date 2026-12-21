import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CalendarRange,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Sparkles,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useStaffRole } from "@/lib/backend/roles";
import { apiJson } from "@/lib/api/client";
import {
  downloadXlsx,
  printPdfReport,
  type ExportRange,
  type ExportSheet,
} from "@/lib/admin-export";
import { inputCls } from "@/components/admin/AdminUI";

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

const detailsCopy = {
  ar: {
    subtitle: "نزل التفاصيل الحالية بصيغة جاهزة للشغل",
    range: "النطاق الزمني",
    all: "كل التواريخ",
    clear: "مسح",
    excelDesc: "جداول قابلة للفلترة والتحليل",
    pdfDesc: "تقرير أنيق جاهز للطباعة",
  },
  en: {
    subtitle: "Download the current details, ready to use",
    range: "Date range",
    all: "All dates",
    clear: "Clear",
    excelDesc: "Filterable tables for analysis",
    pdfDesc: "Polished print-ready report",
  },
  fr: {
    subtitle: "Téléchargez les détails actuels",
    range: "Période",
    all: "Toutes les dates",
    clear: "Effacer",
    excelDesc: "Tableaux filtrables",
    pdfDesc: "Rapport prêt à imprimer",
  },
  de: {
    subtitle: "Aktuelle Details herunterladen",
    range: "Zeitraum",
    all: "Alle Daten",
    clear: "Löschen",
    excelDesc: "Filterbare Tabellen",
    pdfDesc: "Druckfertiger Bericht",
  },
  it: {
    subtitle: "Scarica i dettagli correnti",
    range: "Periodo",
    all: "Tutte le date",
    clear: "Cancella",
    excelDesc: "Tabelle filtrabili",
    pdfDesc: "Report pronto da stampare",
  },
  es: {
    subtitle: "Descarga los detalles actuales",
    range: "Periodo",
    all: "Todas las fechas",
    clear: "Borrar",
    excelDesc: "Tablas filtrables",
    pdfDesc: "Informe listo para imprimir",
  },
  ru: {
    subtitle: "Скачать текущие данные",
    range: "Период",
    all: "Все даты",
    clear: "Сбросить",
    excelDesc: "Таблицы с фильтрами",
    pdfDesc: "Готовый к печати отчёт",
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
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState<CSSProperties | undefined>(undefined);
  const rootRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const positionPanel = useCallback(() => {
    const summary = summaryRef.current;
    if (!summary || window.innerWidth < 768) {
      setPanelStyle(undefined);
      return;
    }
    const rect = summary.getBoundingClientRect();
    const margin = 16;
    const width = Math.min(544, window.innerWidth - margin * 2);
    const rtl = document.documentElement.dir === "rtl";
    const preferredLeft = rtl ? rect.left : rect.right - width;
    const left = Math.max(margin, Math.min(preferredLeft, window.innerWidth - width - margin));
    const panelHeight = panelRef.current?.offsetHeight ?? 0;
    let top = rect.bottom + 10;
    if (panelHeight && top + panelHeight > window.innerHeight - margin) {
      const above = rect.top - panelHeight - 10;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - panelHeight - margin);
    }
    setPanelStyle({ left, top, width });
  }, []);

  useEffect(() => {
    if (!open) return;
    positionPanel();
    const frame = window.requestAnimationFrame(positionPanel);
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", positionPanel);
    window.addEventListener("scroll", positionPanel, true);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", positionPanel);
      window.removeEventListener("scroll", positionPanel, true);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, positionPanel]);

  const c = copy[lang as keyof typeof copy] ?? copy.en;
  const d = detailsCopy[lang as keyof typeof detailsCopy] ?? detailsCopy.en;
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
    <details
      ref={rootRef}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group relative inline-block max-w-full align-top"
      data-export-premium="true"
    >
      <summary
        ref={summaryRef}
        className="box-border inline-flex h-11 w-fit max-w-full shrink-0 cursor-pointer list-none select-none items-center gap-2.5 whitespace-nowrap rounded-full border border-copper/35 bg-gradient-to-br from-card via-card to-copper/15 py-1 pe-3.5 ps-1 text-sm font-extrabold leading-none text-foreground shadow-[0_14px_34px_-20px_rgba(0,0,0,0.75)] transition duration-200 hover:border-copper/70 hover:shadow-[0_20px_42px_-22px_rgba(0,0,0,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-background [&::-webkit-details-marker]:hidden"
        aria-label={`${c.export}: ${title}`}
      >
        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-copper to-primary text-copper-foreground shadow-[0_10px_24px_-12px_rgba(0,0,0,0.8)]">
          <Download size={16} aria-hidden />
        </span>
        <span className="shrink-0 leading-none">{c.export}</span>
        <ChevronDown
          size={15}
          aria-hidden
          className="shrink-0 text-muted-foreground transition duration-200 group-open:rotate-180"
        />
      </summary>
      <div
        ref={panelRef}
        data-export-panel="true"
        style={panelStyle}
        className="admin-export-panel overflow-y-auto overscroll-contain rounded-[1.5rem] border border-copper/25 bg-card shadow-[0_28px_80px_-32px_rgba(0,0,0,0.85)] ring-1 ring-foreground/5"
      >
        <div className="border-b border-border/80 bg-gradient-to-br from-copper/15 via-background/70 to-card px-4 py-3.5 sm:px-5">
          <p className="flex items-center gap-2 text-sm font-extrabold text-foreground">
            <Sparkles size={16} aria-hidden className="shrink-0 text-copper" />
            <span className="min-w-0 break-words leading-snug">{title}</span>
          </p>
          <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">
            {d.subtitle}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          {dateRange && (
            <fieldset className="mb-4 min-w-0 rounded-2xl border border-border/80 bg-background/60 p-3 shadow-inner sm:p-3.5">
              <legend className="sr-only">{d.range}</legend>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-foreground">
                  <CalendarRange size={14} aria-hidden className="text-copper" />
                  {d.range}
                </span>
                {range.from || range.to ? (
                  <button
                    type="button"
                    className="rounded-full px-2 py-1 text-[11px] font-bold text-copper transition hover:bg-copper/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
                    onClick={() => setRange({ from: "", to: "" })}
                  >
                    {d.clear}
                  </button>
                ) : (
                  <span className="rounded-full bg-secondary px-2 py-1 text-[11px] font-bold text-secondary-foreground">
                    {d.all}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 min-[440px]:grid-cols-2">
                <label className="block min-w-0 text-xs font-bold text-muted-foreground">
                  <span className="block whitespace-nowrap leading-5">{c.from}</span>
                  <input
                    type="date"
                    lang="ar-EG"
                    className={`${inputCls} mt-1 block min-w-0 max-w-full rounded-xl px-2.5 text-[13px] font-semibold shadow-sm focus:border-copper focus:ring-copper/40`}
                    value={range.from}
                    max={range.to || undefined}
                    onChange={(event) => setRange({ ...range, from: event.target.value })}
                  />
                </label>
                <label className="block min-w-0 text-xs font-bold text-muted-foreground">
                  <span className="block whitespace-nowrap leading-5">{c.to}</span>
                  <input
                    type="date"
                    lang="ar-EG"
                    className={`${inputCls} mt-1 block min-w-0 max-w-full rounded-xl px-2.5 text-[13px] font-semibold shadow-sm focus:border-copper focus:ring-copper/40`}
                    value={range.to}
                    min={range.from || undefined}
                    onChange={(event) => setRange({ ...range, to: event.target.value })}
                  />
                </label>
              </div>
            </fieldset>
          )}
          <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2">
            <button
              type="button"
              className="group/format flex min-h-24 min-w-0 flex-col items-start justify-between gap-3 rounded-2xl border border-emerald-600/30 bg-gradient-to-br from-emerald-500/15 via-card to-card p-3.5 text-start shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-500/60 hover:shadow-[0_18px_38px_-24px_rgba(0,0,0,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-wait disabled:opacity-60"
              disabled={!!busy}
              onClick={() => void run("xlsx")}
            >
              <span className="grid size-10 place-items-center rounded-xl bg-emerald-600 text-white shadow-[0_12px_26px_-14px_rgba(0,0,0,0.85)]">
                <FileSpreadsheet size={19} aria-hidden />
              </span>
              <span>
                <span className="block text-sm font-extrabold text-foreground">
                  {busy === "xlsx" ? c.busy : c.excel}
                </span>
                <span className="mt-0.5 block break-words text-[11px] leading-snug text-muted-foreground">
                  {d.excelDesc}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="group/format flex min-h-24 min-w-0 flex-col items-start justify-between gap-3 rounded-2xl border border-rose-600/30 bg-gradient-to-br from-rose-500/15 via-card to-card p-3.5 text-start shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-rose-500/60 hover:shadow-[0_18px_38px_-24px_rgba(0,0,0,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:cursor-wait disabled:opacity-60"
              disabled={!!busy}
              onClick={() => void run("pdf")}
            >
              <span className="grid size-10 place-items-center rounded-xl bg-rose-600 text-white shadow-[0_12px_26px_-14px_rgba(0,0,0,0.85)]">
                <FileText size={19} aria-hidden />
              </span>
              <span>
                <span className="block text-sm font-extrabold text-foreground">
                  {busy === "pdf" ? c.busy : c.pdf}
                </span>
                <span className="mt-0.5 block break-words text-[11px] leading-snug text-muted-foreground">
                  {d.pdfDesc}
                </span>
              </span>
            </button>
          </div>
          {error && (
            <p
              className="mt-3 break-words rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs font-bold leading-relaxed text-destructive"
              role="alert"
            >
              {error}
            </p>
          )}
        </div>
      </div>
    </details>
  );
}

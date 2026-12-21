import { brandImageMetadata } from "@/lib/social-metadata";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Download,
  FilterX,
  ReceiptText,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";
import { useBooking } from "@/lib/booking/db";
import { paymentStatusKey } from "@/lib/booking/payment-labels";
import { financeSummary } from "@/lib/booking/finance";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { formatMinor, useBc } from "@/lib/booking/copy";
import { Button } from "@/components/ui/button";
import { inputCls } from "@/components/admin/AdminUI";
import { CurrencyAccounts } from "@/components/admin/CurrencyAccounts";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { paymentBaseMinor } from "@/lib/booking/payment-currency";
import { TabLedgerPanel } from "@/components/admin/TabLedgerPanel";
import { tabLedgerCopy } from "@/lib/tab-ledger-copy";
import { toCsv } from "@/lib/csv";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { paymentSheet } from "@/lib/admin-export-sheets";
export const Route = createFileRoute("/_authenticated/admin/payments")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Payments — Siwa Palace owner workspace" },
      { name: "description", content: "Siwa Palace payments, refunds and outstanding balances." },
      { property: "og:title", content: "Payments — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Siwa Palace payments, refunds and outstanding balances.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PaymentsPage,
});
function PaymentsPage() {
  const { price, currency } = usePriceDisplay();
  const bc = useBc();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const { data } = useBooking();
  const [tab, setTab] = useState<"payments" | "tab">("payments");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const finance = financeSummary(data);
  const cc = useCurrencyCopy();
  const rows = [...data.payments]
    .filter((p) => p.currency === "USD")
    .filter((p) => !kind || p.kind === kind)
    .filter((p) => !status || p.status === status)
    .filter((p) => {
      const r = data.reservations.find((r) => r.id === p.reservationId);
      return (
        !query || `${r?.reference} ${r?.guest.name}`.toLowerCase().includes(query.toLowerCase())
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const usdPayments = data.payments.filter((p) => p.currency === "USD");
  const filteredIn = rows
    .filter((p) => p.kind === "payment")
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const filteredOut = rows
    .filter((p) => p.kind === "refund")
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const filtersActive = Boolean(query || kind || status);
  const clearFilters = () => {
    setQuery("");
    setKind("");
    setStatus("");
  };
  const download = () => {
    const content = toCsv([
      [
        "reference",
        "kind",
        "status",
        "amount_minor",
        "currency",
        "base_usd_minor",
        "original_payment_id",
        "method",
        "note",
        "created_at",
      ],
      ...rows.map((p) => [
        data.reservations.find((r) => r.id === p.reservationId)?.reference ?? p.reservationId,
        p.kind,
        p.status,
        p.amountMinor,
        p.currency,
        paymentBaseMinor(p),
        p.originalPaymentId ?? "",
        p.method,
        p.note ?? "",
        p.createdAt,
      ]),
    ]);
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "siwa-palace-financial-ledger.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const kpis = [
    { label: dc("collected"), amount: finance.collected, bar: "bg-emerald-500" },
    { label: dc("refunds"), amount: finance.refunded, bar: "bg-rose-500" },
    { label: dc("net"), amount: finance.net, bar: "bg-copper" },
    { label: dc("balance"), amount: finance.outstanding, bar: "bg-amber-500" },
  ];
  const kpiMax = Math.max(1, ...kpis.map((k) => Math.abs(k.amount)));
  return (
    <div className="min-w-0">
      <header className="border-t-4 border-copper pt-5 sm:pt-7">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="min-w-0">
            <p className="flex items-center gap-3 text-[11px] font-extrabold uppercase tracking-[0.28em] text-copper">
              <span aria-hidden className="h-px w-10 shrink-0 bg-copper" />
              Siwa Palace
            </p>
            <h1 className="mt-3 break-words text-4xl font-extrabold leading-none tracking-tight text-foreground sm:text-5xl">
              {bc("adm.pay.title")}
            </h1>
            <button
              type="button"
              onClick={() => window.print()}
              className="mt-3 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-bold print:hidden"
            >
              {lang === "ar" ? "طباعة" : "Print"}
            </button>
            <p className="mt-3 text-sm font-bold text-muted-foreground">
              {currency === cc("base") || lang === "ar"
                ? cc("base")
                : `${cc("base")} · ${currency}`}
            </p>
          </div>
          <div className="min-w-0 lg:text-end">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-muted-foreground">
              {dc("net")}
            </p>
            <p className="mt-1 break-words text-4xl font-extrabold leading-none tracking-tight tabular-nums text-foreground sm:text-5xl">
              <bdi className="tabular-nums">{price(finance.net)}</bdi>
            </p>
            <p className="mt-2 text-sm font-semibold text-muted-foreground">
              {dc("collected")}:{" "}
              <span className="font-extrabold tabular-nums text-foreground">
                <bdi className="tabular-nums">{price(finance.collected)}</bdi>
              </span>
            </p>
            <div className="mt-4 flex flex-wrap gap-2 lg:justify-end">
              <AdminExportButtons
                section="payments"
                title={bc("adm.pay.title")}
                filename="siwa-palace-payments"
                sheets={(range) => [paymentSheet(data, rows, lang, range)]}
              />
              <Button
                variant="outline"
                className="min-h-11 rounded-full border-foreground/30 bg-card px-5 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper hover:bg-secondary hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/25 active:translate-y-0 disabled:translate-y-0"
                onClick={download}
                disabled={!rows.length}
              >
                <Download aria-hidden />
                CSV
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="sticky top-16 z-20 -mx-4 mt-6 border-y border-border bg-background/95 px-4 py-3 shadow-[0_18px_36px_-28px_rgba(0,0,0,0.8)] backdrop-blur lg:-mx-8 lg:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-border bg-secondary p-1 shadow-inner"
            role="tablist"
            aria-label={bc("adm.pay.title")}
          >
            {(
              [
                { id: "payments", label: tabLedgerCopy(lang, "paymentsTab") },
                { id: "tab", label: tabLedgerCopy(lang, "tabTab") },
              ] as const
            ).map((item) => (
              <Button
                key={item.id}
                role="tab"
                aria-selected={tab === item.id}
                variant="ghost"
                className={
                  tab === item.id
                    ? "min-h-11 shrink-0 rounded-full bg-foreground px-5 font-extrabold text-background shadow-[0_10px_24px_-12px_rgba(0,0,0,0.8)] transition hover:bg-foreground hover:text-background focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/40 active:scale-[0.98]"
                    : "min-h-11 shrink-0 rounded-full px-5 font-extrabold text-muted-foreground transition hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/30 active:scale-[0.98]"
                }
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>
          {tab === "payments" && (
            <div className="flex min-w-0 flex-1 flex-wrap gap-2 sm:flex-nowrap lg:max-w-2xl lg:ms-auto">
              <div className="relative min-w-0 flex-1 basis-full sm:basis-auto">
                <Search
                  aria-hidden
                  size={16}
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  autoComplete="off"
                  enterKeyHint="search"
                  className={inputCls + " min-h-11 ps-9"}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={dc("search")}
                  aria-label={dc("search")}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {tab === "tab" ? (
        <div className="pt-6">
          <TabLedgerPanel />
        </div>
      ) : (
        <div className="space-y-6 pt-6">
          <CurrencyAccounts data={data} />
          <section aria-label={cc("base")} className="min-w-0">
            <h2 className="flex items-center gap-3 text-base font-extrabold tracking-tight text-foreground">
              <span aria-hidden className="h-6 w-1 shrink-0 rounded-full bg-copper" />
              {currency === cc("base") || lang === "ar"
                ? cc("base")
                : `${cc("base")} · ${currency}`}
            </h2>
            <div className="mt-4 overflow-hidden rounded-[1.75rem] border border-border bg-border shadow-[0_24px_55px_-38px_rgba(0,0,0,0.85)]">
              <div className="grid grid-cols-2 gap-px xl:grid-cols-4">
                {kpis.map((kpi) => (
                  <div
                    key={kpi.label}
                    className="group min-w-0 bg-card p-4 transition hover:bg-secondary/60 sm:p-5"
                  >
                    <p className="truncate text-[11px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
                      {kpi.label}
                    </p>
                    <p className="mt-2 break-words text-xl font-extrabold leading-tight tabular-nums text-foreground sm:text-2xl">
                      <bdi className="tabular-nums">{price(kpi.amount)}</bdi>
                    </p>
                    <div
                      aria-hidden
                      className="mt-4 h-1.5 overflow-hidden rounded-full bg-secondary shadow-inner"
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 group-hover:brightness-110 ${kpi.bar}`}
                        style={{
                          width: `${
                            kpi.amount === 0
                              ? 0
                              : Math.max(6, Math.round((Math.abs(kpi.amount) / kpiMax) * 100))
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <dl className="grid grid-cols-1 gap-px border-t border-border bg-border text-sm sm:grid-cols-3">
                {[
                  { label: dc("pendingRefund"), amount: finance.pendingRefund },
                  { label: dc("tax"), amount: finance.tax },
                  { label: dc("fees"), amount: finance.fees },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex min-w-0 items-baseline justify-between gap-3 bg-card px-4 py-3 transition hover:bg-secondary/60 sm:px-5"
                  >
                    <dt className="truncate font-semibold text-muted-foreground">{item.label}</dt>
                    <dd className="shrink-0 font-extrabold tabular-nums text-foreground">
                      <bdi className="tabular-nums">{price(item.amount)}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section
            aria-label={dc("ledger")}
            className="relative overflow-hidden rounded-[1.75rem] border border-border bg-card"
          >
            <div
              aria-hidden
              className="h-1 bg-gradient-to-l from-copper via-primary to-emerald-500"
            />
            <div className="p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground">
                    <ReceiptText size={23} aria-hidden />
                  </span>
                  <div>
                    <h2 className="text-xl font-extrabold tracking-tight">{dc("ledger")}</h2>
                    <p className="mt-0.5 text-sm font-medium text-muted-foreground">
                      {dc("ledgerHint")}
                    </p>
                  </div>
                </div>
                <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-secondary px-3.5 text-sm font-extrabold tabular-nums">
                  <ReceiptText size={15} aria-hidden className="text-copper" />
                  {rows.length}
                </span>
              </div>

              <dl className="mt-5 grid grid-cols-3 overflow-hidden rounded-2xl border border-border bg-secondary/50">
                {[
                  {
                    label: dc("collected"),
                    value: filteredIn,
                    tone: "text-emerald-600 dark:text-emerald-400",
                  },
                  {
                    label: dc("refunds"),
                    value: filteredOut,
                    tone: "text-rose-600 dark:text-rose-400",
                  },
                  { label: dc("net"), value: filteredIn - filteredOut, tone: "text-foreground" },
                ].map((item, i) => (
                  <div
                    key={item.label}
                    className={`min-w-0 px-3 py-3.5 text-center sm:px-5 ${i ? "border-s border-border" : ""}`}
                  >
                    <dt className="truncate text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground sm:text-xs">
                      {item.label}
                    </dt>
                    <dd
                      className={`mt-1 truncate text-base font-extrabold tabular-nums sm:text-xl ${item.tone}`}
                    >
                      <bdi>{formatMinor(item.value, lang, "USD")}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="mt-5 rounded-[1.5rem] border border-border bg-secondary/40 p-3 sm:p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="flex rounded-full border border-border bg-card p-1"
                    role="group"
                    aria-label={bc("adm.pay.kind")}
                  >
                    {[
                      { value: "", label: bc("adm.res.all"), count: usdPayments.length },
                      {
                        value: "payment",
                        label: dc("payment"),
                        count: usdPayments.filter((p) => p.kind === "payment").length,
                      },
                      {
                        value: "refund",
                        label: dc("refund"),
                        count: usdPayments.filter((p) => p.kind === "refund").length,
                      },
                    ].map((option) => {
                      const active = kind === option.value;
                      return (
                        <button
                          key={option.value || "all"}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setKind(option.value)}
                          style={
                            active
                              ? { background: "var(--foreground)", color: "var(--background)" }
                              : undefined
                          }
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-extrabold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper sm:px-4"
                        >
                          {option.label}
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${active ? "bg-copper text-white" : "bg-secondary text-muted-foreground"}`}
                          >
                            {option.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    role="group"
                    aria-label={bc("adm.pay.status")}
                  >
                    {[
                      "",
                      "succeeded",
                      "pending",
                      "failed",
                      "refund_pending",
                      "refund_completed",
                    ].map((value) => {
                      const active = status === value;
                      return (
                        <button
                          key={value || "all-status"}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setStatus(value)}
                          style={
                            active
                              ? {
                                  background: "#f59e0b",
                                  color: "#111827",
                                  borderColor: "#f59e0b",
                                }
                              : undefined
                          }
                          className="min-h-10 shrink-0 rounded-full border border-border bg-card px-3.5 text-sm font-bold transition hover:border-copper hover:text-copper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
                        >
                          {value
                            ? dc(paymentStatusKey(value as Parameters<typeof paymentStatusKey>[0]))
                            : bc("adm.res.all")}
                        </button>
                      );
                    })}
                  </div>
                  {filtersActive && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-3.5 text-sm font-extrabold text-rose-700 transition hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                    >
                      <FilterX size={16} aria-hidden />
                      {dc("clearFilters")}
                    </button>
                  )}
                </div>
              </div>

              {rows.length ? (
                <ul className="mt-4 space-y-2.5">
                  {rows.map((p) => {
                    const r = data.reservations.find((r) => r.id === p.reservationId);
                    const isRefund = p.kind === "refund";
                    const failed = p.status === "failed";
                    const pending = p.status.includes("pending");
                    const StatusIcon = failed ? XCircle : pending ? Clock3 : CheckCircle2;
                    return (
                      <li
                        key={p.id}
                        className="group grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-[1.5rem] border border-border bg-card p-4 transition hover:border-copper/60 hover:bg-secondary/60 focus-within:bg-secondary/60 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:p-5"
                      >
                        <span
                          aria-hidden
                          className={`relative grid size-12 shrink-0 place-items-center rounded-2xl border text-base font-extrabold uppercase ${
                            isRefund
                              ? "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-400"
                              : "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400"
                          }`}
                        >
                          {r?.guest.name?.trim()?.charAt(0) || "•"}
                          <span className="absolute -bottom-1.5 -end-1.5 grid size-6 place-items-center rounded-full border border-border bg-card">
                            {isRefund ? <RotateCcw size={13} /> : <ArrowDownLeft size={14} />}
                          </span>
                        </span>
                        <div className="min-w-0">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
                            <p className="min-w-0 truncate text-base font-extrabold">
                              {r?.guest.name ?? r?.reference ?? p.reservationId}
                            </p>
                            <span
                              className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-extrabold tracking-wide"
                              dir="ltr"
                            >
                              {r?.reference ?? p.reservationId}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-extrabold"
                              style={
                                failed
                                  ? {
                                      background: "#ffe4e6",
                                      color: "#881337",
                                      borderColor: "#f43f5e",
                                    }
                                  : pending
                                    ? {
                                        background: "#fef3c7",
                                        color: "#78350f",
                                        borderColor: "#f59e0b",
                                      }
                                    : {
                                        background: "#dcfce7",
                                        color: "#14532d",
                                        borderColor: "#16a34a",
                                      }
                              }
                            >
                              <StatusIcon size={13} aria-hidden />
                              {dc(paymentStatusKey(p.status))}
                            </span>
                          </div>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-muted-foreground">
                            <span className="font-bold text-foreground/80">
                              {isRefund ? dc("refund") : dc("payment")}
                            </span>
                            <span aria-hidden>·</span>
                            <span>{dc(p.method)}</span>
                            <span aria-hidden>·</span>
                            <time dateTime={p.createdAt}>{formatDateTime(lang, p.createdAt)}</time>
                            {p.note ? (
                              <>
                                <span aria-hidden>·</span>
                                <span className="min-w-0 truncate">{p.note}</span>
                              </>
                            ) : null}
                          </p>
                        </div>
                        <p
                          className={`col-start-2 text-xl font-extrabold tabular-nums sm:col-start-auto sm:text-end sm:text-2xl ${
                            isRefund
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          <bdi>
                            {isRefund ? "−" : "+"}
                            {formatMinor(p.amountMinor, lang, "USD")}
                          </bdi>
                        </p>
                        <Link
                          to="/admin/reservations"
                          aria-label={`${dc("openReservation")} ${r?.reference ?? p.reservationId}`}
                          title={dc("openReservation")}
                          className="col-start-2 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-full border border-border bg-secondary px-4 text-sm font-extrabold transition hover:border-copper hover:text-copper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper sm:col-start-auto sm:size-11 sm:justify-center sm:p-0"
                        >
                          <span className="sm:hidden">{dc("openReservation")}</span>
                          <ArrowUpRight size={18} aria-hidden className="rtl:-scale-x-100" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="mt-4 grid place-items-center rounded-[1.5rem] border border-dashed border-border bg-secondary/30 px-6 py-14 text-center">
                  <span className="grid size-16 place-items-center rounded-full border border-border bg-card text-copper">
                    <ReceiptText size={28} aria-hidden />
                  </span>
                  <p className="mt-4 text-base font-extrabold">
                    {kind === "refund" && lang === "ar"
                      ? "لا توجد استردادات في هذه الفترة"
                      : bc("adm.pay.empty")}
                  </p>
                  {filtersActive && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground px-5 text-sm font-extrabold text-background transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
                    >
                      <FilterX size={16} aria-hidden />
                      {dc("clearFilters")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

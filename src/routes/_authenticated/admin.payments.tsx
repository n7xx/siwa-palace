import { brandImageMetadata } from "@/lib/social-metadata";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  Download,
  FilterX,
  ReceiptText,
  RotateCcw,
  Search,
  Wallet,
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
  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Wallet size={26} aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
                Siwa Palace
              </p>
              <h1 className="mt-1">{bc("adm.pay.title")}</h1>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <AdminExportButtons
              section="payments"
              title={bc("adm.pay.title")}
              filename="siwa-palace-payments"
              sheets={(range) => [paymentSheet(data, rows, lang, range)]}
            />
            <Button
              variant="outline"
              className="min-h-11 rounded-full px-5 font-bold shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2"
              onClick={download}
              disabled={!rows.length}
            >
              <Download />
              CSV
            </Button>
          </div>
        </div>
      </div>
      <div
        className="flex w-fit max-w-full gap-1.5 overflow-x-auto rounded-full border border-border bg-secondary/70 p-1.5 shadow-inner"
        role="tablist"
        aria-label={bc("adm.pay.title")}
      >
        <Button
          role="tab"
          aria-selected={tab === "payments"}
          variant="ghost"
          style={
            tab === "payments"
              ? {
                  background: "var(--foreground)",
                  color: "var(--background)",
                  boxShadow: "0 10px 24px -12px rgba(0,0,0,.7)",
                }
              : undefined
          }
          className="min-h-11 shrink-0 rounded-full px-5 font-extrabold transition hover:-translate-y-0.5 focus-visible:ring-2"
          onClick={() => setTab("payments")}
        >
          {tabLedgerCopy(lang, "paymentsTab")}
        </Button>
        <Button
          role="tab"
          aria-selected={tab === "tab"}
          variant="ghost"
          style={
            tab === "tab"
              ? {
                  background: "var(--foreground)",
                  color: "var(--background)",
                  boxShadow: "0 10px 24px -12px rgba(0,0,0,.7)",
                }
              : undefined
          }
          className="min-h-11 shrink-0 rounded-full px-5 font-extrabold transition hover:-translate-y-0.5 focus-visible:ring-2"
          onClick={() => setTab("tab")}
        >
          {tabLedgerCopy(lang, "tabTab")}
        </Button>
      </div>
      {tab === "tab" ? (
        <div>
          <TabLedgerPanel />
        </div>
      ) : (
        <>
          <CurrencyAccounts data={data} />
          <h2 className="mt-2 flex items-center gap-2 text-base">
            <CreditCard size={18} aria-hidden className="text-copper" />
            {cc("base")} · {currency}
          </h2>
          <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: dc("collected"), amount: finance.collected },
              { label: dc("refunds"), amount: finance.refunded },
              { label: dc("net"), amount: finance.net },
              { label: dc("balance"), amount: finance.outstanding },
            ].map((s) => (
              <div
                key={s.label}
                className="relative overflow-hidden rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-secondary/50 p-5 shadow-[0_18px_45px_-30px_rgba(0,0,0,0.7)] transition hover:-translate-y-0.5"
              >
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {s.label}
                </p>
                <p className="mt-3 break-words text-2xl font-extrabold tabular-nums">
                  <bdi className="tabular-nums">{price(s.amount)}</bdi>
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 text-sm text-muted-foreground [&>p]:rounded-full [&>p]:border [&>p]:border-border [&>p]:bg-card [&>p]:px-4 [&>p]:py-2 [&>p]:shadow-sm">
            <p>
              {dc("pendingRefund")}:{" "}
              <span className="font-medium text-foreground">
                <bdi className="tabular-nums">{price(finance.pendingRefund)}</bdi>
              </span>
            </p>
            <p>
              {dc("tax")}: <bdi className="tabular-nums">{price(finance.tax)}</bdi>
            </p>
            <p>
              {dc("fees")}: <bdi className="tabular-nums">{price(finance.fees)}</bdi>
            </p>
          </div>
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
                <div className="relative">
                  <Search
                    aria-hidden
                    size={18}
                    className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    type="search"
                    autoComplete="off"
                    enterKeyHint="search"
                    className={
                      inputCls +
                      " h-12 rounded-full border-border bg-card ps-11 pe-4 text-base font-semibold"
                    }
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={dc("search")}
                    aria-label={dc("search")}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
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
                        className="group grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-[1.5rem] border border-border bg-card p-4 transition hover:border-copper/60 hover:bg-secondary/40 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:p-5"
                      >
                        <span
                          aria-hidden
                          className={`grid size-12 shrink-0 place-items-center rounded-2xl border ${
                            isRefund
                              ? "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-400"
                              : "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400"
                          }`}
                        >
                          {isRefund ? <RotateCcw size={21} /> : <ArrowDownLeft size={22} />}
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
                  <p className="mt-4 text-base font-extrabold">{bc("adm.pay.empty")}</p>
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
        </>
      )}
    </div>
  );
}

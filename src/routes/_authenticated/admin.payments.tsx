import { brandImageMetadata } from "@/lib/social-metadata";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Download, Search } from "lucide-react";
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
            <p className="mt-3 text-sm font-bold text-muted-foreground">
              {cc("base")} · {currency}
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
              <select
                className={
                  inputCls +
                  " min-h-11 w-auto min-w-0 flex-1 cursor-pointer pe-8 transition hover:border-copper/60 sm:flex-none"
                }
                aria-label={bc("adm.pay.kind")}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">{bc("adm.res.all")}</option>
                <option value="payment">{dc("payment")}</option>
                <option value="refund">{dc("refund")}</option>
              </select>
              <select
                className={
                  inputCls +
                  " min-h-11 w-auto min-w-0 flex-1 cursor-pointer pe-8 transition hover:border-copper/60 sm:flex-none"
                }
                value={status}
                aria-label={bc("adm.pay.status")}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">{bc("adm.res.all")}</option>
                {(
                  ["succeeded", "failed", "pending", "refund_pending", "refund_completed"] as const
                ).map((s) => (
                  <option key={s} value={s}>
                    {dc(paymentStatusKey(s))}
                  </option>
                ))}
              </select>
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
              {cc("base")} · {currency}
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

          <section className="overflow-hidden rounded-[1.75rem] border border-border bg-card shadow-[0_24px_55px_-38px_rgba(0,0,0,0.85)]">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
              <h2 className="min-w-0 truncate text-lg font-extrabold tracking-tight text-foreground">
                {dc("ledger")}
              </h2>
              <span className="shrink-0 rounded-full bg-foreground px-3 py-1 text-xs font-extrabold tabular-nums text-background">
                {rows.length}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-sm">
                <thead>
                  <tr className="bg-secondary/80 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                    <th className="px-4 py-3 text-start font-extrabold sm:px-5">
                      {bc("bk.conf.reference")}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold sm:px-5">
                      {bc("adm.pay.kind")}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold sm:px-5">
                      {bc("adm.pay.status")}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold sm:px-5">
                      {bc("adm.pay.date")}
                    </th>
                    <th className="px-4 py-3 text-end font-extrabold sm:px-5">
                      {bc("adm.pay.amount")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const r = data.reservations.find((r) => r.id === p.reservationId);
                    const guestName = r?.guest.name?.trim();
                    return (
                      <tr
                        key={p.id}
                        className="border-t border-border/70 transition hover:bg-secondary/60 focus-within:bg-secondary/60"
                      >
                        <td className="px-4 py-3.5 sm:px-5">
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              aria-hidden
                              className="grid size-10 shrink-0 place-items-center rounded-full bg-foreground text-sm font-extrabold uppercase text-background shadow-sm ring-2 ring-copper/30"
                            >
                              {guestName?.charAt(0) || "•"}
                            </span>
                            <span className="min-w-0">
                              <span className="block max-w-56 truncate font-extrabold text-foreground">
                                {guestName || r?.reference || p.reservationId}
                              </span>
                              <Link
                                to="/admin/reservations"
                                className="mt-0.5 inline-block rounded font-mono text-xs font-bold text-copper transition hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper/50"
                              >
                                {r?.reference ?? p.reservationId}
                              </Link>
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-foreground sm:px-5">
                          <span
                            aria-hidden
                            className={`me-2 inline-block size-2 rounded-full align-middle ${
                              p.kind === "refund" ? "bg-rose-500" : "bg-emerald-500"
                            }`}
                          />
                          {dc(p.kind)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 sm:px-5">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-extrabold ${
                              p.status === "failed"
                                ? "border-rose-600 bg-rose-100 text-rose-950 dark:border-rose-400 dark:bg-rose-950 dark:text-rose-100"
                                : p.status.includes("pending")
                                  ? "border-amber-600 bg-amber-100 text-amber-950 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-100"
                                  : "border-emerald-600 bg-emerald-100 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950 dark:text-emerald-100"
                            }`}
                          >
                            {dc(paymentStatusKey(p.status))}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-medium tabular-nums text-muted-foreground sm:px-5">
                          {formatDateTime(lang, p.createdAt, { dateStyle: "medium" })}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-3.5 text-end text-base font-extrabold tabular-nums sm:px-5 ${
                            p.kind === "refund"
                              ? "text-rose-700 dark:text-rose-300"
                              : "text-foreground"
                          }`}
                        >
                          {p.kind === "refund" ? "−" : ""}
                          <bdi className="tabular-nums">
                            {formatMinor(p.amountMinor, lang, "USD")}
                          </bdi>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!rows.length && (
                <p className="border-t border-border/70 p-10 text-center text-sm font-semibold text-muted-foreground">
                  {bc("adm.pay.empty")}
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
